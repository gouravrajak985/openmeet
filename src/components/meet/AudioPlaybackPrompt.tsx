"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Room, RoomEvent } from "livekit-client";
import { VolumeX } from "lucide-react";

/**
 * Shown when the browser blocked remote audio (autoplay policy, mostly iOS
 * and Safari: video plays, audio is silent). Tapping it calls
 * room.startAudio() inside the gesture, which resumes every remote audio
 * element. livekit-client reports the blocked state through
 * room.canPlaybackAudio and RoomEvent.AudioPlaybackStatusChanged.
 */
export default function AudioPlaybackPrompt({ room }: { room: Room }) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      room.on(RoomEvent.AudioPlaybackStatusChanged, onChange);
      return () => {
        room.off(RoomEvent.AudioPlaybackStatusChanged, onChange);
      };
    },
    [room],
  );
  const canPlaybackAudio = useSyncExternalStore(
    subscribe,
    () => room.canPlaybackAudio,
    () => true,
  );

  if (canPlaybackAudio) return null;

  return (
    <div className="fixed inset-x-0 top-16 z-50 flex justify-center px-4 animate-fade-in">
      <button
        type="button"
        onClick={() => {
          room.startAudio().catch(() => {
            // still blocked: the prompt stays visible for another try
          });
        }}
        className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-md-primary text-md-on-primary text-sm font-bold shadow-lg active:scale-95 transition-transform cursor-pointer"
      >
        <VolumeX className="w-4 h-4" />
        Tap to enable audio
      </button>
    </div>
  );
}
