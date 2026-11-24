import { useEffect, useState, useRef } from "react";
import {
  Room,
  RoomEvent,
  ConnectionState,
  VideoPresets,
  DisconnectReason,
  setLogLevel,
  LogLevel,
} from "livekit-client";

// LiveKit's debug/info logging runs on every signal and stats tick; in busy
// rooms it measurably costs main-thread time. Keep warnings and errors.
if (process.env.NODE_ENV === "production") setLogLevel(LogLevel.warn);
import type { MeetingExitReason } from "@/store/useMeetingStore";
import { useMeetingStore } from "@/store/useMeetingStore";
import { toast } from "sonner";
import { toAppError } from "@/types/error-types";
import {
  canParticipantUseMicrophone,
  canParticipantUseCamera,
} from "@/components/meet/participant-permissions";
import { rejoinRoom, shouldRejoin } from "./rejoin";

interface UseRoomConnectionOptions {
  serverUrl: string;
  token: string;
  /**
   * Fresh join token for an automatic rejoin after a lost connection. Resolves
   * to null when the meeting is no longer active; throws to retry. Without it
   * a lost connection goes straight to the exit screen.
   */
  getFreshToken?: () => Promise<string | null>;
}

const REJOIN_TOAST_ID = "room-rejoin";

export function exitReasonFor(reason?: DisconnectReason): MeetingExitReason {
  switch (reason) {
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return "ended";
    case DisconnectReason.PARTICIPANT_REMOVED:
      return "removed";
    case DisconnectReason.CLIENT_INITIATED:
      return "left";
    default:
      return "lost";
  }
}

export function useRoomConnection({ serverUrl, token, getFreshToken }: UseRoomConnectionOptions) {
  // latest callback without reconnecting the room when it changes
  const getFreshTokenRef = useRef(getFreshToken);
  useEffect(() => {
    getFreshTokenRef.current = getFreshToken;
  }, [getFreshToken]);
  const [room, setRoom] = useState<Room | null>(null);
  const {
    setConnectionStatus,
    audioEnabled,
    videoEnabled,
    audioDeviceId,
    videoDeviceId,
    setVideoDeviceId,
    setAudioDeviceId,
    setAudioEnabled,
    setVideoEnabled,
  } = useMeetingStore();
  const connectingRef = useRef(false);

  useEffect(() => {
    if (!serverUrl || !token) {
      return;
    }
    if (room || connectingRef.current) {
      return;
    }
    connectingRef.current = true;
    setConnectionStatus(true, false, null);
    // Tuned for many participants on ordinary laptops:
    // - adaptiveStream subscribes each tile at its on-screen size (device
    //   pixel ratio) and pauses hidden/background tiles, so small grid tiles
    //   pull the 180p/360p layer instead of the top layer.
    // - 720p capture with VP8 simulcast (720p/360p/180p) is far cheaper to
    //   encode and decode than 1080p VP9 SVC, and VP8 is hardware-decoded
    //   almost everywhere.
    // - degradationPreference keeps the frame rate smooth under CPU or
    //   network pressure by lowering resolution first.
    const r = new Room({
      adaptiveStream: {
        pixelDensity: "screen",
        pauseVideoInBackground: true,
      },
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        facingMode: "user",
      },
      publishDefaults: {
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        videoCodec: "vp8",
        videoEncoding: {
          maxBitrate: 1_700_000,
          maxFramerate: 30,
          priority: "high",
        },
        screenShareEncoding: {
          maxBitrate: 2_500_000,
          maxFramerate: 15,
          priority: "high",
        },
        degradationPreference: "maintain-framerate",
        simulcast: true,
        stopMicTrackOnMute: false,
        dtx: true,
        red: true,
      },
    });
    // Exit screens apply only to a session that actually connected; a failed
    // first connect keeps its own error handling.
    let connectedOnce = false;
    let rejoining = false;
    const abort = new AbortController();
    const handleConnected = () => {
      connectedOnce = true;
      setConnectionStatus(false, true, null);
      if (!rejoining) toast.success("Successfully connected to meeting");
    };
    const showExit = (reason: MeetingExitReason) => {
      // Record why before flipping the connection flag, so the page shows the
      // matching exit screen instead of falling back to the pre-join screen.
      useMeetingStore.getState().setExitReason(reason);
      setConnectionStatus(false, false, null);
    };
    // Lost connection (e.g. the SFU node died): keep the meeting on screen and
    // rejoin through the load balancer with a fresh token.
    const startRejoin = async () => {
      const getToken = getFreshTokenRef.current;
      if (!getToken) return showExit("lost");
      rejoining = true;
      setConnectionStatus(true, true, null);
      toast.loading("Connection lost. Rejoining the meeting...", {
        id: REJOIN_TOAST_ID,
        duration: Infinity,
      });
      const result = await rejoinRoom({ room: r, url: serverUrl, getToken, signal: abort.signal });
      rejoining = false;
      if (result === "aborted") return toast.dismiss(REJOIN_TOAST_ID);
      if (result === "rejoined") {
        // A rejoin starts a fresh chat like any join: no history (deletes made
        // while away could not be applied to it).
        useMeetingStore.getState().clearChat();
        toast.success("Rejoined the meeting", { id: REJOIN_TOAST_ID, duration: 4000 });
        setConnectionStatus(false, true, null);
        await publishLocalMedia(r, true);
        return;
      }
      toast.dismiss(REJOIN_TOAST_ID);
      showExit(result === "ended" ? "ended" : "lost");
    };
    const handleDisconnected = (reason?: DisconnectReason) => {
      if (!connectedOnce) return setConnectionStatus(false, false, null);
      if (!rejoining && !abort.signal.aborted && shouldRejoin(reason)) {
        void startRejoin();
        return;
      }
      // a failed attempt inside the rejoin loop also ends in Disconnected
      if (rejoining) return;
      showExit(exitReasonFor(reason));
    };
    const handleReconnecting = () => {
      setConnectionStatus(true, true, null);
      toast.warning("Network unstable, reconnecting...");
    };
    const handleReconnected = () => {
      setConnectionStatus(false, true, null);
      toast.success("Reconnected to meeting");
    };
    r.on(RoomEvent.Connected, handleConnected);
    r.on(RoomEvent.Disconnected, handleDisconnected);
    r.on(RoomEvent.Reconnecting, handleReconnecting);
    r.on(RoomEvent.Reconnected, handleReconnected);
    // Turn on the mic and camera the user chose (on the first join, and again
    // after an automatic rejoin, whose new session starts with no tracks).
    async function publishLocalMedia(r: Room, isRejoin = false) {
      const { videoEnabled, audioEnabled, videoDeviceId, audioDeviceId } =
        useMeetingStore.getState();
      // Check if the local participant has permission to use the microphone and camera
      const canUseMicrophone = canParticipantUseMicrophone(r.localParticipant);
      const canUseCamera = canParticipantUseCamera(r.localParticipant);
      if (!isRejoin && ((!canUseCamera && videoEnabled) || (!canUseMicrophone && audioEnabled))) {
        toast.info("Some media controls need host permission in this meeting.");
      }
      if (!canUseMicrophone) setAudioEnabled(false);
      if (!canUseCamera) setVideoEnabled(false);
      if (!canUseMicrophone && !canUseCamera) return;
      await new Promise((resolve) => setTimeout(resolve, 400));
      const isMediaSupported = typeof navigator !== "undefined" && !!navigator.mediaDevices;
      if (!isMediaSupported && (videoEnabled || audioEnabled)) {
        toast.warning(
          "Camera/Microphone access is not supported on unsecure HTTP connections. Please use HTTPS or localhost.",
        );
      }
      // Attempt to enable the camera if allowed and supported
      if (videoEnabled && canUseCamera && isMediaSupported) {
        let success = false;
        // Try to enable the camera with the preferred device ID first
        try {
          await r.localParticipant.setCameraEnabled(true, {
            deviceId: videoDeviceId ? { exact: videoDeviceId } : undefined,
            resolution: VideoPresets.h720.resolution,
          });
          success = true;
        } catch {
          // First attempt failed, try fallback
        }
        // If the initial attempt to enable the camera failed, try to find a fallback camera
        if (!success) {
          try {
            const vDevices = await Room.getLocalDevices("videoinput");
            const otherCameras = vDevices.filter(
              (d) => d.deviceId !== videoDeviceId && d.deviceId !== "",
            );
            if (otherCameras.length > 0) {
              await r.localParticipant.setCameraEnabled(true, {
                deviceId: { exact: otherCameras[0].deviceId },
                resolution: VideoPresets.h720.resolution,
              });
              setVideoDeviceId(otherCameras[0].deviceId);
              success = true;
              toast.info("Selected camera was busy. Switched to fallback camera.", {
                id: "room-cam-fallback",
              });
            }
          } catch {
            // Fallback failed
          }
        }
        // If all attempts to enable the camera failed, notify the user
        if (!success) {
          try {
            await new Promise((resolve) => setTimeout(resolve, 600));
            await r.localParticipant.setCameraEnabled(true, {
              deviceId: videoDeviceId || undefined,
              resolution: VideoPresets.h720.resolution,
            });
          } catch {
            toast.error(
              "Failed to enable camera. Please make sure your camera is not in use by another app.",
            );
          }
        }
      }
      // Attempt to enable the microphone if allowed and supported
      if (audioEnabled && canUseMicrophone && isMediaSupported) {
        let success = false;
        // Try to enable the microphone with the preferred device ID first
        try {
          await r.localParticipant.setMicrophoneEnabled(true, {
            deviceId: audioDeviceId || undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          });
          success = true;
        } catch {
          // First attempt failed, try fallback
        }
        // If the initial attempt to enable the microphone failed, try to find a fallback microphone
        if (!success) {
          try {
            const aDevices = await Room.getLocalDevices("audioinput");
            const otherMics = aDevices.filter(
              (d) => d.deviceId !== audioDeviceId && d.deviceId !== "",
            );
            if (otherMics.length > 0) {
              await r.localParticipant.setMicrophoneEnabled(true, {
                deviceId: otherMics[0].deviceId,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              });
              setAudioDeviceId(otherMics[0].deviceId);
              success = true;
              toast.info("Selected microphone was busy. Switched to fallback microphone.", {
                id: "room-mic-fallback",
              });
            }
          } catch {
            // Fallback failed
          }
        }
        // If all attempts to enable the microphone failed, notify the user
        if (!success) {
          try {
            await new Promise((resolve) => setTimeout(resolve, 600));
            await r.localParticipant.setMicrophoneEnabled(true, {
              deviceId: audioDeviceId || undefined,
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            });
          } catch {
            toast.error("Failed to enable microphone.");
          }
        }
      }
    }
    async function connect() {
      try {
        await r.connect(serverUrl, token);
        setRoom(r);
        connectingRef.current = false;
        await publishLocalMedia(r);
      } catch (unknownErr) {
        const err = toAppError(unknownErr);
        const errMsg = err.message || "Connection failed";
        let userFriendlyMsg = errMsg;
        if (
          errMsg.toLowerCase().includes("full") ||
          errMsg.toLowerCase().includes("limit") ||
          errMsg.toLowerCase().includes("max")
        ) {
          userFriendlyMsg = "Room is full. Participant limit (2) reached for this meeting.";
        }
        setConnectionStatus(false, false, userFriendlyMsg);
        connectingRef.current = false;
        toast.error(userFriendlyMsg);
        r.disconnect();
      }
    }
    connect();
    return () => {
      abort.abort(); // stop a rejoin in progress
      r.off(RoomEvent.Connected, handleConnected);
      r.off(RoomEvent.Disconnected, handleDisconnected);
      r.off(RoomEvent.Reconnecting, handleReconnecting);
      r.off(RoomEvent.Reconnected, handleReconnected);
      r.disconnect();
      setRoom(null);
      connectingRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl, token]);
  // Effect to synchronize the local media state with the room's state
  useEffect(() => {
    if (!room || room.state !== ConnectionState.Connected) return;
    if (!canParticipantUseCamera(room.localParticipant)) return;
    let active = true;
    // Flag to track if the component is still mounted and active
    const syncMedia = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices) {
        return;
      }
      try {
        // Attempt to enable the camera if it is supposed to be enabled
        if (videoEnabled) {
          let deviceId = videoDeviceId;
          if (!deviceId) {
            const vDevices = await Room.getLocalDevices("videoinput");
            if (vDevices.length > 0 && vDevices[0].deviceId) {
              deviceId = vDevices[0].deviceId;
              setVideoDeviceId(deviceId);
            }
          }
          await room.localParticipant.setCameraEnabled(true, {
            deviceId: deviceId ? { exact: deviceId } : undefined,
            resolution: VideoPresets.h720.resolution,
          });
        } else {
          await room.localParticipant.setCameraEnabled(false);
        }
      } catch {
        if (!active) return;
        if (videoEnabled) {
          try {
            const vDevices = await Room.getLocalDevices("videoinput");
            const otherCameras = vDevices.filter(
              (d) => d.deviceId !== videoDeviceId && d.deviceId !== "",
            );
            if (otherCameras.length > 0) {
              await room.localParticipant.setCameraEnabled(true, {
                deviceId: { exact: otherCameras[0].deviceId },
                resolution: VideoPresets.h720.resolution,
              });
              if (active) {
                setVideoDeviceId(otherCameras[0].deviceId);
                toast.info("Selected camera was busy/unavailable. Switched to another camera.", {
                  id: "room-cam-fallback-sync",
                });
              }
              return;
            }
          } catch {
            // Fallback failed
          }
        }
        toast.error("Failed to enable camera. Please make sure it is not in use by another app.", {
          id: "room-cam-error-sync",
        });
      }
    };
    syncMedia();
    return () => {
      active = false;
    };
  }, [videoEnabled, videoDeviceId, room, setVideoDeviceId]);
  // Effect to synchronize the local audio state with the room's state
  useEffect(() => {
    if (!room || room.state !== ConnectionState.Connected) return;
    if (!canParticipantUseMicrophone(room.localParticipant)) return;
    let active = true;
    // Function to synchronize the local media state with the room's state
    const syncMedia = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices) {
        return;
      }
      // If the browser does not support media devices, exit early
      try {
        if (audioEnabled) {
          let deviceId = audioDeviceId;
          if (!deviceId) {
            const aDevices = await Room.getLocalDevices("audioinput");
            if (aDevices.length > 0 && aDevices[0].deviceId) {
              deviceId = aDevices[0].deviceId;
              setAudioDeviceId(deviceId);
            }
          }
          await room.localParticipant.setMicrophoneEnabled(true, {
            deviceId: deviceId || undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          });
        } else {
          await room.localParticipant.setMicrophoneEnabled(false);
        }
      } catch {
        if (!active) return;
        // If enabling the microphone failed, attempt to find a fallback microphone
        if (audioEnabled) {
          try {
            const aDevices = await Room.getLocalDevices("audioinput");
            const otherMics = aDevices.filter(
              (d) => d.deviceId !== audioDeviceId && d.deviceId !== "",
            );
            if (otherMics.length > 0) {
              await room.localParticipant.setMicrophoneEnabled(true, {
                deviceId: otherMics[0].deviceId,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              });
              if (active) {
                setAudioDeviceId(otherMics[0].deviceId);
                toast.info("Selected microphone was busy. Switched to another microphone.", {
                  id: "room-mic-fallback-sync",
                });
              }
              return;
            }
          } catch {
            // Fallback failed
          }
        }
        toast.error("Failed to enable microphone. Please check your system settings.", {
          id: "room-mic-error-sync",
        });
      }
    };
    syncMedia();
    return () => {
      active = false;
    };
  }, [audioEnabled, audioDeviceId, room, setAudioDeviceId]);

  return room;
}
