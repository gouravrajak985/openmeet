"use client";

import { useState } from "react";
import { Room, ConnectionState } from "livekit-client";
import { toast } from "sonner";
import { useMeetingStore } from "@/store/useMeetingStore";
import { Loader2, ChevronDown } from "lucide-react";

type PendingSetting = "lock" | "slow" | "audience" | "reactions";

function Switch({
  checked,
  label,
  disabled,
  onClick,
}: {
  checked: boolean;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative w-10 h-6 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? "bg-md-primary" : "bg-md-surface-variant"
      }`}
    >
      <span
        className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow-sm transition-[left] ${
          checked ? "left-5" : "left-1"
        }`}
      />
    </button>
  );
}

const selectClass =
  "appearance-none rounded-lg border border-md-outline-variant/50 bg-md-surface pl-3 pr-7 py-1.5 text-xs text-md-on-surface outline-none focus:border-md-primary disabled:opacity-50 cursor-pointer";

/** Host and co-host room settings shown at the top of the chat panel. */
export default function ChatLockControl({ room }: { room: Room }) {
  const { chatEnabled, chatSlowModeSeconds, chatAudience, reactionsEnabled, token } =
    useMeetingStore();
  const [pending, setPending] = useState<PendingSetting | null>(null);

  // Every setting is saved in room metadata by the server; the store follows
  // the metadata change, so there is no optimistic update here.
  const save = async (
    setting: PendingSetting,
    path: string,
    body: Record<string, unknown>,
    failure: string,
  ) => {
    if (pending) return;
    setPending(setting);
    try {
      const response = await fetch(`/api/server/${encodeURIComponent(room.name)}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || failure);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : failure);
    } finally {
      setPending(null);
    }
  };

  const isDisabled = Boolean(pending) || room.state !== ConnectionState.Connected;
  const spinner = (setting: PendingSetting) =>
    pending === setting && <Loader2 className="w-3 h-3 animate-spin text-md-primary" />;

  return (
    <div className="flex-shrink-0 px-3 py-3 border-b border-md-outline-variant/30 space-y-3">
      {/* Chat Toggle */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-md-on-surface">Participant chat</span>
          {spinner("lock")}
        </div>
        <Switch
          checked={chatEnabled}
          label="Allow participants to chat"
          disabled={isDisabled}
          onClick={() =>
            save("lock", "chat-lock", { chatEnabled: !chatEnabled }, "Could not change chat")
          }
        />
      </div>

      {/* Who participants' messages go to */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-md-on-surface">Participants send to</span>
          {spinner("audience")}
        </div>
        <div className="relative">
          <select
            value={chatAudience}
            disabled={isDisabled}
            aria-label="Who participants' messages go to"
            onChange={(event) =>
              save(
                "audience",
                "chat-audience",
                { chatAudience: event.target.value },
                "Could not change chat",
              )
            }
            className={selectClass}
          >
            <option value="everyone">Everyone</option>
            <option value="host">Hosts only</option>
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-md-on-surface-variant pointer-events-none" />
        </div>
      </div>

      {/* Slow Mode */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-md-on-surface">Slow mode</span>
          {spinner("slow")}
        </div>
        <div className="relative">
          <select
            value={chatSlowModeSeconds}
            disabled={isDisabled}
            onChange={(event) =>
              save(
                "slow",
                "chat-slow-mode",
                { seconds: Number(event.target.value) },
                "Could not change slow mode",
              )
            }
            className={selectClass}
          >
            <option value={0}>Off</option>
            <option value={5}>5s</option>
            <option value={10}>10s</option>
            <option value={30}>30s</option>
            <option value={60}>60s</option>
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-md-on-surface-variant pointer-events-none" />
        </div>
      </div>

      {/* Reactions Toggle */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-md-on-surface">Participant reactions</span>
          {spinner("reactions")}
        </div>
        <Switch
          checked={reactionsEnabled}
          label="Allow participants to send reactions"
          disabled={isDisabled}
          onClick={() =>
            save(
              "reactions",
              "reactions",
              { reactionsEnabled: !reactionsEnabled },
              "Could not change reactions",
            )
          }
        />
      </div>
    </div>
  );
}
