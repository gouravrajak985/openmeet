"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RoomEvent, type Room } from "livekit-client";
import { toast } from "sonner";

// Must match WAITING_ROOM_TOPIC in src/server/services/meet/waiting-room.services.ts.
const TOPIC = "waiting-room";
// Safety net between pushes: also drops knockers who closed their page.
const REFRESH_MS = 10_000;

export interface WaitingKnock {
  knockId: string;
  name: string;
  email: string | null;
  verified: boolean;
  knockedAt: string;
}

export interface WaitingRoomState {
  enabled: boolean;
  locked: boolean;
  waiting: WaitingKnock[];
  busy: string | null;
  admit: (knockId: string) => void;
  deny: (knockId: string) => void;
  admitAll: () => void;
  setLocked: (locked: boolean) => void;
}

interface WaitingRoomMessage {
  type: "knock" | "changed" | "mode-changed";
  knock?: WaitingKnock;
  mode?: string;
}

// Waiting room for hosts and co-hosts of a meeting (not webinars): the list, live knock alerts and the lock.
export function useWaitingRoom(room: Room, token: string, enabled: boolean): WaitingRoomState {
  const [waiting, setWaiting] = useState<WaitingKnock[]>([]);
  const [locked, setLockedState] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/api/server/${encodeURIComponent(room.name)}`;

  const call = useCallback(
    async <T>(path: string, init: RequestInit = {}): Promise<T> => {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...init.headers,
        },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.success) throw new Error(body?.message || "Something went wrong");
      return body.data as T;
    },
    [base, token],
  );

  const refresh = useCallback(async () => {
    try {
      const data = await call<{ locked: boolean; waiting: WaitingKnock[] }>("/waiting-room");
      setWaiting(Array.isArray(data?.waiting) ? data.waiting : []);
      setLockedState(data?.locked === true);
    } catch {
      // Transient failures are fine; the next push or interval catches up.
    }
  }, [call]);

  const act = useCallback(
    async (key: string, path: string, body?: object) => {
      setBusy(key);
      try {
        await call(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Something went wrong");
      } finally {
        setBusy(null);
        void refresh();
      }
    },
    [call, refresh],
  );

  const admit = useCallback(
    (knockId: string) => void act(knockId, `/waiting-room/${knockId}/admit`),
    [act],
  );
  const deny = useCallback(
    (knockId: string) => void act(knockId, `/waiting-room/${knockId}/deny`),
    [act],
  );
  const admitAll = useCallback(() => void act("all", "/waiting-room/admit-all"), [act]);
  const setLocked = useCallback(
    (next: boolean) => void act("lock", "/lock", { locked: next }),
    [act],
  );

  const admitRef = useRef(admit);
  useEffect(() => {
    admitRef.current = admit;
  }, [admit]);

  useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, REFRESH_MS);

    const onData = (
      payload: Uint8Array,
      _participant?: unknown,
      _kind?: unknown,
      topic?: string,
    ) => {
      if (topic !== TOPIC) return;
      let message: WaitingRoomMessage;
      try {
        message = JSON.parse(new TextDecoder().decode(payload));
      } catch {
        return;
      }
      if (message.type === "mode-changed") {
        setLockedState(message.mode === "waiting_room");
      }
      if (message.type === "knock" && message.knock) {
        const knock = message.knock;
        toast(`${knock.name} wants to join`, {
          description: knock.verified && knock.email ? knock.email : "Guest",
          action: { label: "Admit", onClick: () => admitRef.current(knock.knockId) },
        });
      }
      void refresh();
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [enabled, refresh, room]);

  return {
    enabled,
    locked,
    waiting: enabled ? waiting : [],
    busy,
    admit,
    deny,
    admitAll,
    setLocked,
  };
}
