"use client";
import { useEffect, useState } from "react";
import { Room, RoomEvent } from "livekit-client";

// Brand screen: shown instead of avatars when nobody has a camera on and
// nothing is shared. The name comes from the room metadata ("brandName"),
// set by the server from the API client that created the session.

export function getBrandName(metadata?: string): string | null {
  if (!metadata) return null;
  try {
    const value = JSON.parse(metadata);
    const name = value && typeof value === "object" ? value.brandName : null;
    return typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : null;
  } catch {
    return null;
  }
}

export function useBrandName(room: Room | null): string | null {
  const [name, setName] = useState<string | null>(() => getBrandName(room?.metadata));
  useEffect(() => {
    if (!room) return;
    const sync = () => setName(getBrandName(room.metadata));
    sync();
    room.on(RoomEvent.RoomMetadataChanged, sync);
    room.on(RoomEvent.Connected, sync);
    room.on(RoomEvent.Reconnected, sync);
    return () => {
      room.off(RoomEvent.RoomMetadataChanged, sync);
      room.off(RoomEvent.Connected, sync);
      room.off(RoomEvent.Reconnected, sync);
    };
  }, [room]);
  return name;
}

export function BrandScreen({ name, note }: { name: string; note?: string }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-black rounded-3xl px-6 text-center animate-fade-in">
      <span className="text-white font-semibold tracking-tight text-[clamp(1.5rem,4vw,3.25rem)] leading-tight text-balance">
        {name}
      </span>
      {note && <span className="text-white/60 text-sm">{note}</span>}
    </div>
  );
}
