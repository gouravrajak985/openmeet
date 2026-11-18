import { useEffect, useState, useCallback, useRef } from "react";
import { Room, RoomEvent, Participant, RemoteParticipant } from "livekit-client";

/**
 * Room participants as React state.
 *
 * LiveKit fires many events per participant (connected, track published,
 * subscribed, muted, metadata...). When dozens of people join at once, a
 * setState per event re-rendered the whole room hundreds of times a second.
 * All events are coalesced into at most one update per animation frame.
 * Join/leave are not announced with toasts: in large rooms they flooded the
 * screen and cost a render each.
 */
export function useParticipants(room: Room | null) {
  const [localParticipant, setLocalParticipant] = useState(room?.localParticipant || null);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [activeSpeaker, setActiveSpeaker] = useState<Participant | null>(null);

  // Bumped (at most once per frame) when track states or subscriptions change.
  const [updateKey, setUpdateKey] = useState(0);

  const frameRef = useRef<number | null>(null);
  const listDirtyRef = useRef(false);

  const flush = useCallback(() => {
    frameRef.current = null;
    if (!room) return;
    if (listDirtyRef.current) {
      listDirtyRef.current = false;
      setLocalParticipant(room.localParticipant);
      setRemoteParticipants(Array.from(room.remoteParticipants.values()));
    }
    setUpdateKey((k) => k + 1);
  }, [room]);

  /** Schedule one coalesced update; `listChanged` refreshes the participant list too. */
  const schedule = useCallback(
    (listChanged = false) => {
      if (listChanged) listDirtyRef.current = true;
      if (frameRef.current !== null) return;
      frameRef.current =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(flush)
          : (setTimeout(flush, 16) as unknown as number);
    },
    [flush],
  );

  useEffect(() => {
    if (!room) {
      Promise.resolve().then(() => {
        setLocalParticipant(null);
        setRemoteParticipants([]);
      });
      return;
    }

    schedule(true);

    const onListChange = () => schedule(true);
    const onTrackChange = () => schedule(false);

    // Active speaker changes several times a second; only update when it differs.
    let lastSpeaker: string | null = null;
    const onActiveSpeakers = (speakers: Participant[]) => {
      const next = speakers[0] ?? null;
      const id = next?.identity ?? null;
      if (id === lastSpeaker) return;
      lastSpeaker = id;
      setActiveSpeaker(next);
    };

    const listEvents = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
    ] as const;
    const trackEvents = [
      RoomEvent.ParticipantPermissionsChanged,
      RoomEvent.ParticipantMetadataChanged,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
      RoomEvent.TrackSubscriptionStatusChanged,
    ] as const;

    listEvents.forEach((event) => room.on(event, onListChange));
    trackEvents.forEach((event) => room.on(event, onTrackChange));
    room.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakers);

    return () => {
      listEvents.forEach((event) => room.off(event, onListChange));
      trackEvents.forEach((event) => room.off(event, onTrackChange));
      room.off(RoomEvent.ActiveSpeakersChanged, onActiveSpeakers);
      if (frameRef.current !== null) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameRef.current);
        else clearTimeout(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [room, schedule]);

  return {
    localParticipant,
    remoteParticipants,
    activeSpeaker,
    updateKey, // expose updateKey so consumer can use it in dependency lists
  };
}
