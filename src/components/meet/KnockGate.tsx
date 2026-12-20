"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, Clock, DoorClosed, Hourglass, Loader2 } from "lucide-react";
import GateScreen from "./GateScreen";

const POLL_MS = 2_500;

const PRIMARY_BUTTON =
  "btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
const OUTLINE_BUTTON =
  "btn-press md-state-layer inline-flex items-center justify-center rounded-md-full border border-md-outline px-7 py-3 short:px-5 short:py-2 text-sm short:text-xs font-medium text-md-primary";

type Phase =
  | { kind: "asking" }
  | { kind: "waiting"; knockToken: string }
  | { kind: "denied"; retryAt: number; retrySeconds: number }
  | { kind: "error"; message: string }
  | { kind: "ended" };

interface ApiBody<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

async function post<T>(url: string, body: object): Promise<{ status: number; body: ApiBody<T> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: ((await res.json().catch(() => ({}))) ?? {}) as ApiBody<T> };
}

function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1_000));
}

// The waiting room, from the visitor's side. The meeting is locked: having entered their name on the
// pre-join screen, the person asks to join, waits for a host or co-host, then connects with the token
// the host's answer carries.
export default function KnockGate({
  roomId,
  name,
  onToken,
  onLeave,
}: {
  roomId: string;
  name: string;
  onToken: (token: string) => void;
  /** Back to the pre-join screen. */
  onLeave: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "asking" });
  const base = `/api/server/${encodeURIComponent(roomId)}/knock`;
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  // Ask to join (on arrival, and again after "Ask again").
  useEffect(() => {
    if (phase.kind !== "asking") return;
    let cancelled = false;
    void post<{ knockToken: string }>(base, { name }).then(({ status, body }) => {
      if (cancelled) return;
      if (status === 410) setPhase({ kind: "ended" });
      else if (body.success && body.data?.knockToken)
        setPhase({ kind: "waiting", knockToken: body.data.knockToken });
      else setPhase({ kind: "error", message: body.message || "Couldn't ask to join." });
    });
    return () => {
      cancelled = true;
    };
  }, [phase.kind, base, name]);

  // Polling is also the heartbeat: the host's list drops knocks whose page stopped checking in.
  const knockToken = phase.kind === "waiting" ? phase.knockToken : null;
  useEffect(() => {
    if (!knockToken) return;
    let stopped = false;
    const check = async () => {
      const { status, body } = await post<{
        status: string;
        token?: string;
        retryAfterSeconds?: number;
      }>(`${base}/status`, { knockToken }).catch(() => ({ status: 0, body: {} as ApiBody<never> }));
      if (stopped) return;
      if (status === 410) {
        stopped = true;
        setPhase({ kind: "ended" });
      } else if (status === 404) {
        stopped = true;
        setPhase({ kind: "asking" });
      } else if (body.data?.status === "admitted" && body.data.token) {
        stopped = true;
        onTokenRef.current(body.data.token);
      } else if (body.data?.status === "denied") {
        stopped = true;
        const retrySeconds = body.data.retryAfterSeconds ?? 0;
        setPhase({ kind: "denied", retryAt: Date.now() + retrySeconds * 1_000, retrySeconds });
      }
    };
    const timer = setInterval(check, POLL_MS);
    void check();

    // Leaving the page takes the knock off the host's list straight away.
    const cancel = () => {
      if (!stopped) {
        navigator.sendBeacon?.(
          `${base}/cancel`,
          new Blob([JSON.stringify({ knockToken })], { type: "application/json" }),
        );
      }
    };
    window.addEventListener("pagehide", cancel);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("pagehide", cancel);
    };
  }, [knockToken, base]);

  // The clock can lag a moment behind the denial, so never show more than the server's own figure.
  const secondsLeft = Math.min(
    useCountdown(phase.kind === "denied" ? phase.retryAt : null),
    phase.kind === "denied" ? phase.retrySeconds : 0,
  );

  if (phase.kind === "ended") {
    return (
      <GateScreen
        tone="error"
        icon={<Clock className="w-10 h-10" />}
        title="This meeting has ended"
        description="It's no longer possible to join."
      />
    );
  }

  if (phase.kind === "denied") {
    return (
      <GateScreen
        tone="error"
        icon={<Ban className="w-10 h-10" />}
        title="You weren't let in"
        description="The host didn't let you in this time."
      >
        <button
          type="button"
          disabled={secondsLeft > 0}
          onClick={() => setPhase({ kind: "asking" })}
          className={PRIMARY_BUTTON}
        >
          {secondsLeft > 0 ? `Ask again in ${secondsLeft}s` : "Ask again"}
        </button>
        <button type="button" onClick={onLeave} className={OUTLINE_BUTTON}>
          Back
        </button>
      </GateScreen>
    );
  }

  if (phase.kind === "error") {
    return (
      <GateScreen
        tone="error"
        icon={<DoorClosed className="w-10 h-10" />}
        title="Couldn't ask to join"
        description={phase.message}
      >
        <button
          type="button"
          onClick={() => setPhase({ kind: "asking" })}
          className={PRIMARY_BUTTON}
        >
          Try again
        </button>
        <button type="button" onClick={onLeave} className={OUTLINE_BUTTON}>
          Back
        </button>
      </GateScreen>
    );
  }

  return (
    <GateScreen
      eyebrow="Waiting room"
      icon={<Hourglass className="w-11 h-11" />}
      title="Waiting to be let in"
      description="This meeting is locked. The host knows you're here, and you'll join automatically as soon as they let you in."
    >
      <div className="inline-flex items-center gap-2.5 text-md-on-surface-variant text-sm">
        <Loader2 className="h-4 w-4 animate-spin" /> Waiting for the host…
      </div>
      <button
        type="button"
        className={OUTLINE_BUTTON}
        onClick={() => {
          if (phase.kind === "waiting") {
            void post(`${base}/cancel`, { knockToken: phase.knockToken }).catch(() => undefined);
          }
          onLeave();
        }}
      >
        Leave the waiting room
      </button>
    </GateScreen>
  );
}
