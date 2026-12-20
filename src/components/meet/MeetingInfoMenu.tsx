"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import MeetMenu from "./MeetMenu";

// The room's link for others: the page's own address without the host's sign-in token (which is kept in
// the #fragment or ?query of the host's link and must never be shared).
function shareLink(roomId: string): string {
  return `${window.location.origin}/meet/${encodeURIComponent(roomId)}`;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };
  return (
    <div className="rounded-xl px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-md-on-surface-variant">
        {label}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <span className="min-w-0 flex-1 select-all truncate font-mono text-sm" title={value}>
          {value}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-md-on-surface-variant hover:bg-md-surface-container-highest hover:text-md-on-surface"
          aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}
          title={copied ? "Copied" : "Copy"}
        >
          {copied ? <Check className="h-4 w-4 text-md-primary" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

// Top left of the room: the meeting's name and id; opens to copy or share the meeting id and link.
export default function MeetingInfoMenu({
  roomId,
  title,
  noun,
}: {
  roomId: string;
  title: string | null;
  noun: string;
}) {
  const link = typeof window === "undefined" ? "" : shareLink(roomId);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <MeetMenu
      label={`${noun === "webinar" ? "Webinar" : "Meeting"} details`}
      width={320}
      triggerClassName="control-btn flex max-w-[40vw] items-center gap-2 rounded-full border border-transparent px-3 py-2 text-left hover:border-md-outline-variant hover:bg-md-surface-container"
      trigger={
        <>
          <span className="min-w-0">
            {title && (
              <span className="block truncate text-sm font-semibold text-md-on-surface">
                {title}
              </span>
            )}
            <span className="block truncate font-mono text-xs font-semibold tracking-wide text-md-on-surface-variant">
              {roomId}
            </span>
          </span>
          <ChevronDown className="h-4 w-4 flex-none text-md-on-surface-variant" aria-hidden />
        </>
      }
    >
      {() => (
        <div>
          <CopyRow label={`${noun === "webinar" ? "Webinar" : "Meeting"} ID`} value={roomId} />
          <CopyRow label="Link to join" value={link} />
          {canShare && (
            <button
              type="button"
              onClick={() =>
                void navigator
                  .share({ title: title ?? "Join my meeting", url: link })
                  .catch(() => undefined)
              }
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-md-primary px-3 py-2.5 text-sm font-semibold text-md-on-primary hover:bg-md-primary/90"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              Share link
            </button>
          )}
        </div>
      )}
    </MeetMenu>
  );
}
