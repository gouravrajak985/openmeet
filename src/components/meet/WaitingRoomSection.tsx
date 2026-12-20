"use client";

import { Check, Loader2, Lock, LockOpen, ShieldCheck, X } from "lucide-react";
import type { WaitingRoomState } from "@/hooks/media-server/useWaitingRoom";

// Top of the participants panel in meetings: the lock toggle and the people waiting to be let in.
export default function WaitingRoomSection({ waitingRoom }: { waitingRoom: WaitingRoomState }) {
  const { locked, waiting, busy, admit, deny, admitAll, setLocked } = waitingRoom;

  return (
    <div className="flex-shrink-0 border-b border-md-outline-variant/30 px-3 py-3 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {locked ? (
            <Lock className="w-4 h-4 text-md-primary shrink-0" />
          ) : (
            <LockOpen className="w-4 h-4 text-md-on-surface-variant shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-md-on-surface">Lock meeting</p>
            <p className="text-[10px] text-md-on-surface-variant">
              {locked ? "Newcomers wait to be let in" : "Anyone with the link joins"}
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={locked}
          aria-label="Lock meeting"
          disabled={busy === "lock"}
          onClick={() => setLocked(!locked)}
          className={`relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
            locked ? "bg-md-primary" : "bg-md-surface-container-highest"
          }`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
              locked ? "translate-x-4" : ""
            }`}
          />
        </button>
      </div>

      {waiting.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-md-on-surface-variant">
              Waiting · {waiting.length}
            </p>
            {waiting.length > 1 && (
              <button
                type="button"
                onClick={admitAll}
                disabled={busy === "all"}
                className="text-xs font-medium text-md-primary hover:underline disabled:opacity-60"
              >
                {busy === "all" ? "Admitting…" : "Admit all"}
              </button>
            )}
          </div>
          <ul className="space-y-1.5" aria-label="People waiting to join">
            {waiting.map((knock) => (
              <li
                key={knock.knockId}
                className="flex items-center gap-2 rounded-lg bg-md-surface-container px-2.5 py-2 animate-fade-in"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-md-on-surface">{knock.name}</p>
                  <p className="flex items-center gap-1 truncate text-[10px] text-md-on-surface-variant">
                    {knock.verified ? (
                      <>
                        <ShieldCheck className="h-3 w-3 shrink-0 text-md-tertiary" />
                        {knock.email}
                      </>
                    ) : (
                      "Guest"
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deny(knock.knockId)}
                  disabled={busy === knock.knockId}
                  aria-label={`Deny ${knock.name}`}
                  className="grid h-7 w-7 place-items-center rounded-md text-md-on-surface-variant hover:bg-md-error-container hover:text-md-on-error-container disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => admit(knock.knockId)}
                  disabled={busy === knock.knockId}
                  aria-label={`Admit ${knock.name}`}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-md-primary px-2.5 text-[11px] font-medium text-md-on-primary hover:bg-md-primary-hover disabled:opacity-60"
                >
                  {busy === knock.knockId ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  Admit
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
