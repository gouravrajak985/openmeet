"use client";

import { useState, useEffect } from "react";
import { Room, ConnectionState } from "livekit-client";
import { useParticipants } from "@/hooks/media-server/useParticipants";
import { useScreenShare } from "@/hooks/media-server/useScreenShare";
import { useBrandName } from "./brand-screen";
import { useChat } from "@/hooks/media-server/useChat";
import { useMeetingStore } from "@/store/useMeetingStore";
import ReactionControls from "./ReactionControls";
import ReactionOverlay, { useReactionDisplay } from "./ReactionOverlay";
import dynamic from "next/dynamic";
// Side panels load on first open, keeping them out of the meeting page's
// initial JavaScript.
const ChatPanel = dynamic(() => import("./ChatPanel"), { ssr: false });
const ParticipantsPanel = dynamic(() => import("./ParticipantsPanel"), { ssr: false });
const SettingsPanel = dynamic(() => import("./SettingsPanel"), { ssr: false });
import LeaveConfirmModal from "./LeaveConfirmModal";
import { toast } from "sonner";
import { useModerationEvents } from "@/hooks/media-server/useModerationEvents";
import { useTranscribe } from "@/hooks/media-server/useTranscribe";
import CaptionOverlay from "./CaptionOverlay";
import RemoteParticipantAudio from "./RemoteParticipantAudio";
import AudioPlaybackPrompt from "./AudioPlaybackPrompt";
import { emitEmbedEvent } from "./embed-bridge";
import {
  canParticipantUseMicrophone,
  canParticipantUseCamera,
  isPanelParticipant,
  canParticipantShareScreen,
  isCoHostOrAbove,
} from "./participant-permissions";

import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Monitor,
  MonitorOff,
  Hand,
  MessageSquare,
  Users,
  Clock,
  Circle,
  PhoneOff,
  ChevronUp,
  LogOut,
} from "lucide-react";
import LayoutManager from "./layout/LayoutManager";
import LayoutMenu from "./LayoutMenu";
import MeetingInfoMenu from "./MeetingInfoMenu";
import MoreMenu from "./MoreMenu";
import MeetMenu, { MeetMenuItem } from "./MeetMenu";
import { findPipShare, MeetingPipPortal, useMeetingPip } from "./MeetingPip";
import { useWaitingRoom } from "@/hooks/media-server/useWaitingRoom";

// How long a side panel takes to open or close (matches .panel-inline in globals.css).
const PANEL_MS = 320;

function formatDuration(seconds: number) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mmss = `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  return hrs > 0 ? `${hrs}:${mmss}` : mmss;
}

interface ConferenceRoomProps {
  room: Room;
}

export default function ConferenceRoom({ room }: ConferenceRoomProps) {
  const {
    roomId,
    token,
    audioEnabled,
    videoEnabled,
    toggleCamera,
    toggleMicrophone,
    activeSidebar,
    toggleSidebar,
    unreadChatCount,
    meetDetails,
  } = useMeetingStore();
  {
    /* Use Participants hook */
  }
  const { localParticipant, remoteParticipants, activeSpeaker, updateKey } = useParticipants(room);
  {
    /* Use ScreenShare hook */
  }
  // Room metadata first (set by the server); the meeting details are the
  // fallback for a room that was re-created without it.
  const roomBrandName = useBrandName(room);
  const meetBrandName = useMeetingStore((state) => state.meetDetails?.brandName ?? null);
  const brandName = roomBrandName ?? meetBrandName;
  const { isScreenSharing, toggleScreenShare } = useScreenShare(room);
  {
    /* Use Chat hook */
  }
  const { reactions, showReaction } = useReactionDisplay();
  const { raiseHand, isHandRaised, sendReaction } = useChat(room, showReaction);
  // Other people's raised hands, for the hosts' counter (replaces toasts). Only people still in the
  // room count, so a hand left behind by someone who dropped off can never stick on the counter.
  const raisedHandCount = useMeetingStore(
    (state) =>
      state.raisedHands.filter(
        (id) => id !== room.localParticipant.identity && room.remoteParticipants.has(id),
      ).length,
  );
  {
    /* Initialize and run the auto-transcription / live captions hook */
  }
  useTranscribe(room);
  useModerationEvents(room);
  {
    /* States */
  }
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingLoading, setIsRecordingLoading] = useState(false);
  // Seconds since this person joined the call (the host's timer in the top bar).
  const [duration, setDuration] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setDuration((d) => d + 1), 1000);
    return () => clearInterval(interval);
  }, []);
  // Compact view mode based on viewport dimensions (width < 750 OR height < 550)
  const [isCompactView, setIsCompactView] = useState(false);
  // Side panels sit beside the stage on wide screens, slide over the stage as a drawer on
  // tablets (keeping the header and toolbar usable), and take the whole screen on phones.
  const [panelMode, setPanelMode] = useState<"inline" | "drawer" | "full">("inline");

  // Track viewport dimensions for compact mode
  useEffect(() => {
    const checkCompactMode = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      // Compact mode if width < 750 OR height < 550
      const shouldBeCompact = width < 750 || height < 550;
      setIsCompactView(shouldBeCompact);
      setPanelMode(width < 640 ? "full" : width < 1024 ? "drawer" : "inline");
    };

    checkCompactMode();
    window.addEventListener("resize", checkCompactMode);
    return () => window.removeEventListener("resize", checkCompactMode);
  }, []);

  // Keeps the sidebar mounted after close for as long as it takes to slide out.
  const [renderedSidebar, setRenderedSidebar] = useState<typeof activeSidebar>(null);
  const isPanelClosing = !activeSidebar && !!renderedSidebar;
  // True one frame after the panel mounts (so its width can animate from 0), false as soon as it closes.
  const [panelShown, setPanelShown] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setPanelShown(!!renderedSidebar && !isPanelClosing));
    return () => cancelAnimationFrame(raf);
  }, [renderedSidebar, isPanelClosing]);

  // Role comes from the token metadata, never from "is this me"
  const isAdmin = isCoHostOrAbove(room.localParticipant);
  const reactionsEnabled = useMeetingStore((state) => state.reactionsEnabled);
  const reactionsOffByHost = !reactionsEnabled && !isAdmin;
  // Meetings only: people who opened the link and wait for a host to let them in.
  const waitingRoom = useWaitingRoom(room, token, isAdmin && meetDetails?.type === "meet");
  const waitingCount = waitingRoom.waiting.length;

  // The meeting room fills the viewport: lock page scroll while it's open.
  useEffect(() => {
    document.documentElement.classList.add("room-locked");
    return () => document.documentElement.classList.remove("room-locked");
  }, []);

  useEffect(() => {
    if (activeSidebar) {
      // One-frame defer keeps the entrance animation reliable and avoids
      // synchronous setState inside the effect.
      const raf = requestAnimationFrame(() => setRenderedSidebar(activeSidebar));
      return () => cancelAnimationFrame(raf);
    }
    if (!renderedSidebar) return;
    const timer = setTimeout(() => setRenderedSidebar(null), PANEL_MS);
    return () => clearTimeout(timer);
  }, [activeSidebar, renderedSidebar]);

  // Check recording status on mount (hosts and co-hosts)
  useEffect(() => {
    if (!isAdmin || !roomId || !token) return;
    const checkRecordingStatus = async () => {
      try {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setIsRecording(data.data?.isRecording || false);
        }
      } catch {
        // Ignore errors on initial check
      }
    };
    checkRecordingStatus();
  }, [isAdmin, roomId, token]);

  const toggleRecording = async () => {
    if (isRecordingLoading) return;
    setIsRecordingLoading(true);
    try {
      if (isRecording) {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setIsRecording(false);
          toast.success("Recording stopped");
        } else {
          const data = await res.json();
          toast.error(data.message || "Failed to stop recording");
        }
      } else {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setIsRecording(true);
          toast.success("Recording started");
        } else {
          const data = await res.json();
          toast.error(data.message || "Failed to start recording");
        }
      }
    } catch {
      toast.error("Error toggling recording");
    } finally {
      setIsRecordingLoading(false);
    }
  };

  // Each media source has its own grant. Speaking does not require panel membership.
  const canUseMicrophone = canParticipantUseMicrophone(room.localParticipant);
  const canUseCamera = canParticipantUseCamera(room.localParticipant);
  const canShareScreen = canParticipantShareScreen(room.localParticipant);
  const isWebinar = meetDetails?.type === "webinar";
  // Everyone in a meeting can see who's there (read-only unless host/co-host);
  // webinar audiences stay private.
  const canSeePeople = isAdmin || !isWebinar;
  const isViewOnly = !canUseMicrophone && !canUseCamera && !canShareScreen;
  // Webinar attendees can't publish at all, so their toolbar drops the media buttons entirely.
  const hideMediaControls = isWebinar && isViewOnly;

  // Shown once as a toast so it never covers the stage.
  useEffect(() => {
    if (!isViewOnly) return;
    toast.info("You're attending as a viewer", {
      id: "viewer-notice",
      description: "Microphone, camera and screen share need host permission.",
      duration: 6000,
    });
  }, [isViewOnly]);
  const noPublishReason = isWebinar
    ? "Not allowed without host permission in this webinar"
    : "Not allowed without host permission";

  // Only hosts, co-hosts, and panelists have webinar tiles.
  const stageParticipants = isWebinar
    ? remoteParticipants.filter(isPanelParticipant)
    : remoteParticipants;
  const stageLocalParticipant =
    isWebinar && !isPanelParticipant(localParticipant) ? null : localParticipant;
  // The webinar audience only sees presenters who have their camera on (and any
  // screen share); a presenter with the camera off is heard but gets no tile.
  // Hosts, co-hosts and panelists still see every presenter's tile.
  const isWebinarAudience = isWebinar && !isPanelParticipant(localParticipant);
  // Presenters are here but their cameras are off: show the stage (brand
  // screen) with no message rather than a "waiting" note.
  const stageEmptyMessage =
    !isWebinar || (isWebinarAudience && stageParticipants.length > 0)
      ? undefined
      : "Waiting for the host to start presenting";
  // Every remote microphone is played here, independent of the video layout:
  // tiles may not exist for a speaker (spotlight shows one tile, content-first
  // only screen shares, webinar audience has no tiles), and a speaker must
  // still be heard. Tiles do not play audio, so nobody is heard twice.
  const remoteAudio = remoteParticipants.map((participant) => (
    <RemoteParticipantAudio key={participant.identity} participant={participant} />
  ));
  // The call in a small always-on-top window when the person switches tabs (Chrome and Edge).
  const pip = useMeetingPip(true);
  const pipPeople = [
    ...(stageLocalParticipant ? [stageLocalParticipant] : []),
    ...stageParticipants,
  ];
  {
    /*Handle LeaveConfirm*/
  }
  const handleLeaveConfirm = () => {
    // MeetingPageClient shows the "You left" page (with Rejoin) and the embed
    // bridge reports 'left' via its connection watcher.
    useMeetingStore.getState().setExitReason("left");
    room.disconnect();
  };
  {
    /*Handle EndMeeting*/
  }
  const handleEndMeeting = async () => {
    if (confirm("Are you sure you want to end the meeting for everyone?")) {
      try {
        const res = await fetch(`/api/server/${roomId}/end`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ roomId, token }),
        });

        if (res.ok) {
          // Shows the "Meeting ended" page instead of navigating away.
          useMeetingStore.getState().setExitReason("ended");
          room.disconnect();
          emitEmbedEvent("meeting-ended", { roomId });
        } else {
          toast.error("Failed to end meeting");
        }
      } catch (err) {
        toast.error("Error ending meeting");
      }
    }
  };

  const noun = isWebinar ? "webinar" : "meeting";
  const sidebarShown = !!renderedSidebar && (renderedSidebar !== "participants" || canSeePeople);
  const toolbarButton = (active: boolean) =>
    `control-btn relative p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border ${
      active
        ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
        : "bg-transparent border-transparent hover:bg-md-surface-container hover:border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface"
    }`;

  // The side panel: beside the stage on large screens (after the stage column), over the video as a
  // drawer on tablets (inside the video area, so the control bar stays visible and usable), and
  // full screen on phones.
  const sidebar = sidebarShown && renderedSidebar && (
    <>
      {/* Backdrop when the panel floats over the stage. On tablets it only dims the stage,
                so the header and toolbar stay visible and usable. */}
      {panelMode !== "inline" && (
        <div
          className={`${panelMode === "full" ? "fixed" : "absolute rounded-3xl"} inset-0 bg-black/50 z-40 ${isPanelClosing ? "animate-fade-out" : "animate-fade-in"}`}
          onClick={() => toggleSidebar(renderedSidebar)}
        />
      )}
      <div
        key={panelMode === "inline" ? "inline" : renderedSidebar}
        className={
          panelMode === "full"
            ? `fixed inset-0 z-50 ${isPanelClosing ? "panel-slide-out" : "panel-slide-in"}`
            : panelMode === "drawer"
              ? `absolute top-0 right-0 bottom-0 z-50 max-w-[calc(100%-1rem)] ${isPanelClosing ? "panel-slide-out" : "panel-slide-in"}`
              : // Beside the stage: the wrapper's width grows from 0 to the panel's (and back), so the
                // video and the controls under it narrow and re-centre smoothly, frame by frame,
                // while the panel slides in from the right edge.
                "panel-inline h-full flex-none overflow-hidden"
        }
        data-open={panelMode === "inline" && panelShown ? "" : undefined}
      >
        <div className={panelMode === "inline" ? "panel-inline-inner h-full" : "contents"}>
          {/* Switching panels while one is open cross-fades its content. */}
          <div
            key={renderedSidebar}
            className={panelMode === "inline" ? "h-full animate-fade-in" : "contents"}
          >
            {renderedSidebar === "chat" && (
              <ChatPanel
                room={room}
                onClose={() => toggleSidebar("chat")}
                isFullScreen={panelMode === "full"}
              />
            )}
            {renderedSidebar === "participants" && canSeePeople && (
              <ParticipantsPanel
                room={room}
                waitingRoom={isAdmin && !isWebinar ? waitingRoom : undefined}
                onClose={() => toggleSidebar("participants")}
                isFullScreen={panelMode === "full"}
              />
            )}
            {renderedSidebar === "settings" && (
              <SettingsPanel
                room={room}
                onClose={() => toggleSidebar("settings")}
                isFullScreen={panelMode === "full"}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="h-dvh w-full flex flex-col justify-between bg-md-surface text-md-on-surface overflow-hidden relative font-sans animate-screen-in">
      {remoteAudio}
      <AudioPlaybackPrompt room={room} />
      <ReactionOverlay reactions={reactions} />
      {/* Top bar: meeting details (id and link) on the left, the layout picker on the right. */}
      <header className="relative flex-shrink-0 px-4 py-2 sm:px-6 sm:py-3 flex items-center justify-between gap-2 z-10">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <MeetingInfoMenu roomId={roomId} title={null} noun={noun} />
          {isAdmin && raisedHandCount > 0 && (
            <button
              type="button"
              onClick={() => {
                if (activeSidebar !== "participants") toggleSidebar("participants");
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-md-primary text-md-on-primary text-xs font-bold animate-pop-in cursor-pointer"
              title={`${raisedHandCount} raised ${raisedHandCount === 1 ? "hand" : "hands"}`}
              aria-label={`${raisedHandCount} raised ${raisedHandCount === 1 ? "hand" : "hands"}, show participants`}
            >
              <Hand className="w-3.5 h-3.5 animate-wave" />
              <span>{raisedHandCount}</span>
            </button>
          )}
          {isRecording && (
            <>
              <span className="text-md-outline-variant">|</span>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-md-error">
                <Circle className="w-2.5 h-2.5 fill-md-error animate-pulse" />
                <span>REC</span>
              </div>
            </>
          )}
        </div>
        {/* Hosts and co-hosts: how long the call has run and how many are in it, in the middle. */}
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              if (activeSidebar !== "participants") toggleSidebar("participants");
            }}
            className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-2.5 rounded-full border border-md-outline-variant/40 bg-md-surface-container px-3.5 py-1.5 text-xs font-medium text-md-on-surface-variant transition-colors hover:bg-md-surface-container-high sm:flex"
            title="Show participants"
            aria-label={`Running ${formatDuration(duration)}, ${remoteParticipants.length + 1} in the call${waitingCount ? `, ${waitingCount} waiting` : ""}. Show participants`}
          >
            <span className="flex items-center gap-1.5 font-mono tabular-nums">
              <Clock className="h-3.5 w-3.5 text-md-primary" />
              {formatDuration(duration)}
            </span>
            <span className="h-3.5 w-px bg-md-outline-variant/60" aria-hidden />
            <span className="flex items-center gap-1.5 tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {remoteParticipants.length + 1}
            </span>
            {waitingCount > 0 && (
              <span className="rounded-full bg-md-primary px-2 py-0.5 text-[10px] font-semibold text-md-on-primary">
                {waitingCount} waiting
              </span>
            )}
          </button>
        )}
        <LayoutMenu />
      </header>

      {/* Main Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative mx-2 sm:mx-4 md:mx-10 mb-1 sm:mb-4">
        {/* Stage column: the video and the controls under it. A side panel beside it takes the full height
            of both, and this column narrows, so video and controls re-centre together. */}
        <div className="@container flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
            <LayoutManager
              updateKey={updateKey}
              localParticipant={stageLocalParticipant}
              remoteParticipants={stageParticipants}
              activeSpeaker={activeSpeaker}
              emptyMessage={stageEmptyMessage}
              onOverflowClick={canSeePeople ? () => toggleSidebar("participants") : undefined}
              // Webinars cover a camera-less stage with the brand screen. Meetings always show the
              // participant tiles (avatars), so people can see who is in the call.
              brandName={isWebinar ? brandName : null}
              cameraOnly={isWebinarAudience}
              // Only while the panel takes up room beside the stage: a closing panel
              // already floats over it, so the tiles glide back at once.
              sidePanelOpen={panelMode === "inline" && sidebarShown && !isPanelClosing}
            />
            {/* Real-time Captions Overlay */}
            <CaptionOverlay room={room} />
            {panelMode !== "inline" && sidebar}
          </div>

          {/* Controls — inside the stage column, so they stay centred under the video when a panel opens. */}
          <footer className="flex-shrink-0 pt-2 flex items-center justify-center z-10">
            <div className="flex items-center gap-0 @lg:gap-0.5 @3xl:gap-2 px-1 @lg:px-1.5 @3xl:px-3 py-1 @3xl:py-2 rounded-md-full bg-md-surface-container-high border border-md-outline-variant/40 max-w-full overflow-x-auto scrollbar-hidden">
              {!hideMediaControls && (
                <>
                  {/* Mute Mic */}
                  <button
                    onClick={toggleMicrophone}
                    disabled={!canUseMicrophone}
                    className={`control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                      audioEnabled
                        ? "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                        : "bg-md-error-container border-md-error/40 text-md-on-error-container hover:bg-md-error-container/80"
                    }`}
                    title={
                      canUseMicrophone
                        ? audioEnabled
                          ? "Mute Mic"
                          : "Unmute Mic"
                        : noPublishReason
                    }
                  >
                    {audioEnabled ? (
                      <Mic className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    ) : (
                      <MicOff className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    )}
                  </button>
                  {/* Toggle Camera */}
                  <button
                    onClick={toggleCamera}
                    disabled={!canUseCamera}
                    className={`control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                      videoEnabled
                        ? "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                        : "bg-md-error-container border-md-error/40 text-md-on-error-container hover:bg-md-error-container/80"
                    }`}
                    title={
                      canUseCamera
                        ? videoEnabled
                          ? "Stop Camera"
                          : "Start Camera"
                        : noPublishReason
                    }
                  >
                    {videoEnabled ? (
                      <VideoIcon className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    ) : (
                      <VideoOff className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    )}
                  </button>
                  {/* Screen Share */}
                  <button
                    onClick={toggleScreenShare}
                    disabled={!canShareScreen}
                    className={`control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                      isScreenSharing
                        ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                        : "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                    }`}
                    title={
                      canShareScreen
                        ? isScreenSharing
                          ? "Stop Screen Share"
                          : "Share Screen"
                        : noPublishReason
                    }
                  >
                    {isScreenSharing ? (
                      <MonitorOff className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    ) : (
                      <Monitor className="w-4 h-4 @3xl:w-5 @3xl:h-5 animate-pop-in" />
                    )}
                  </button>
                </>
              )}
              {!hideMediaControls && (
                <span
                  className="hidden @lg:block mx-0.5 h-6 w-px bg-md-outline-variant/50 @3xl:mx-1"
                  aria-hidden
                />
              )}
              {/* Participants (on small screens it's in the More menu instead) */}
              {canSeePeople && !isCompactView && (
                <button
                  onClick={() => toggleSidebar("participants")}
                  className={toolbarButton(activeSidebar === "participants")}
                  title={
                    waitingCount ? `Participants (${waitingCount} waiting)` : "Participants Panel"
                  }
                >
                  <Users className="w-4 h-4 @3xl:w-5 @3xl:h-5" />
                  {waitingCount > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-md-primary text-md-on-primary text-[10px] font-semibold flex items-center justify-center">
                      {waitingCount}
                    </span>
                  ) : (
                    isAdmin &&
                    raisedHandCount > 0 &&
                    activeSidebar !== "participants" && (
                      <span
                        className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-md-primary border-2 border-md-surface flex items-center justify-center text-[9px] font-extrabold text-md-on-primary animate-scale-in"
                        aria-label={`${raisedHandCount} raised ${raisedHandCount === 1 ? "hand" : "hands"}`}
                      >
                        {raisedHandCount}
                      </span>
                    )
                  )}
                </button>
              )}
              {/* Chat */}
              <button
                onClick={() => toggleSidebar("chat")}
                className={toolbarButton(activeSidebar === "chat")}
                title="Chat Panel"
              >
                <MessageSquare className="w-4 h-4 @3xl:w-5 @3xl:h-5" />
                {unreadChatCount > 0 && activeSidebar !== "chat" && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-md-primary border-2 border-md-surface flex items-center justify-center text-[9px] font-extrabold text-md-on-primary animate-scale-in">
                    {unreadChatCount}
                  </span>
                )}
              </button>

              <span
                className="hidden @lg:block mx-0.5 h-6 w-px bg-md-outline-variant/50 @3xl:mx-1"
                aria-hidden
              />
              <ReactionControls
                sendReaction={sendReaction}
                disabled={
                  room.state !== ConnectionState.Connected ||
                  room.localParticipant.permissions?.canPublishData === false ||
                  reactionsOffByHost
                }
                disabledReason={reactionsOffByHost ? "Turned off by the host" : undefined}
              />
              {/* Raise Hand */}
              <button
                onClick={() => raiseHand(!isHandRaised)}
                disabled={remoteParticipants.length === 0}
                className={`control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                  isHandRaised
                    ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                    : "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                }`}
                title={isHandRaised ? "Lower Hand" : "Raise Hand"}
                aria-pressed={isHandRaised}
              >
                <Hand
                  className={`w-4 h-4 @3xl:w-5 @3xl:h-5 ${isHandRaised ? "animate-wave" : ""}`}
                />
              </button>
              {/* More: recording (hosts and co-hosts), picture-in-picture and settings. */}
              <MoreMenu
                canControlRecording={isAdmin}
                isRecording={isRecording}
                isRecordingLoading={isRecordingLoading}
                toggleRecording={toggleRecording}
                onParticipants={
                  canSeePeople && isCompactView ? () => toggleSidebar("participants") : undefined
                }
                participantsCount={waitingCount}
                // On small screens Participants lives in this menu, so its waiting count shows here.
                badgeCount={canSeePeople && isCompactView ? waitingCount : 0}
                onSettings={() => toggleSidebar("settings")}
                onPictureInPicture={pip.supported ? () => void pip.open() : undefined}
                noun={noun}
                buttonClassName="control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full border border-transparent bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface"
              />
              {/* Leaving. Hosts and co-hosts choose: leave (the meeting goes on) or end it for everyone.
                  Everyone else just leaves. */}
              {isAdmin ? (
                <MeetMenu
                  label={`Leave or end the ${noun}`}
                  placement="above"
                  align="end"
                  width={272}
                  triggerClassName="control-btn ml-0.5 @lg:ml-1 @3xl:ml-2 px-2.5 py-2 @lg:px-3 @lg:py-2.5 @3xl:px-4 @3xl:py-3.5 rounded-full border border-transparent bg-md-error text-md-on-error hover:bg-md-error/90 flex items-center gap-1.5"
                  trigger={
                    <>
                      <PhoneOff className="w-4 h-4 @3xl:w-5 @3xl:h-5" />
                      <span className="hidden @3xl:inline text-sm font-semibold whitespace-nowrap">
                        Leave
                      </span>
                      <ChevronUp className="hidden @lg:block w-3.5 h-3.5 @3xl:w-4 @3xl:h-4" />
                    </>
                  }
                >
                  {(close) => (
                    <>
                      <MeetMenuItem
                        icon={<LogOut className="h-4 w-4" />}
                        label={`Leave ${noun}`}
                        hint="Everyone else stays"
                        onClick={() => {
                          close();
                          handleLeaveConfirm();
                        }}
                      />
                      <MeetMenuItem
                        icon={<PhoneOff className="h-4 w-4" />}
                        label="End for everyone"
                        hint={`Closes the ${noun} for all`}
                        tone="danger"
                        onClick={() => {
                          close();
                          void handleEndMeeting();
                        }}
                      />
                    </>
                  )}
                </MeetMenu>
              ) : (
                <button
                  onClick={() => setShowLeaveModal(true)}
                  className="control-btn ml-0.5 @lg:ml-1 @3xl:ml-2 px-2.5 py-2 @lg:px-3 @lg:py-2.5 @3xl:px-4 @3xl:py-3.5 rounded-full border border-transparent bg-md-error text-md-on-error hover:bg-md-error/90 flex items-center gap-2"
                  title={`Leave ${noun}`}
                  aria-label={`Leave ${noun}`}
                >
                  <PhoneOff className="w-4 h-4 @3xl:w-5 @3xl:h-5" />
                  <span className="hidden @3xl:inline text-sm font-semibold whitespace-nowrap">
                    Leave
                  </span>
                </button>
              )}
            </div>
          </footer>
        </div>

        {panelMode === "inline" && sidebar}
      </div>

      <MeetingPipPortal
        pipWindow={pip.pipWindow}
        title={null}
        roomId={roomId}
        people={pipPeople}
        localIdentity={room.localParticipant.identity}
        activeSpeakerId={activeSpeaker?.identity ?? null}
        share={findPipShare(pipPeople, room.localParticipant.identity)}
        cameraOnly={isWebinarAudience}
        showMedia={!hideMediaControls}
        audioEnabled={audioEnabled}
        videoEnabled={videoEnabled}
        canUseMicrophone={canUseMicrophone}
        canUseCamera={canUseCamera}
        onToggleMic={toggleMicrophone}
        onToggleCamera={toggleCamera}
        onLeave={handleLeaveConfirm}
      />

      {/* Leave confirmation modal */}
      {showLeaveModal && (
        <LeaveConfirmModal
          onConfirm={handleLeaveConfirm}
          onCancel={() => setShowLeaveModal(false)}
        />
      )}
    </div>
  );
}
