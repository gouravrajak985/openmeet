"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Smile } from "lucide-react";
import { REACTIONS, type ReactionEmoji } from "./reactions";

export default function ReactionControls({
  sendReaction,
  disabled,
  disabledReason,
}: {
  sendReaction: (emoji: ReactionEmoji) => Promise<void>;
  disabled: boolean;
  /** Shown as the tooltip and spoken label while the button is disabled. */
  disabledReason?: string;
}) {
  const reason = disabled ? disabledReason : undefined;
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  // The control bar scrolls sideways on small screens (overflow-x-auto), which
  // also clips anything that sticks out above it. So the picker is rendered in
  // a portal on <body> and placed with fixed coordinates from the trigger.
  const [position, setPosition] = useState<{ left: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const width = picker.current?.offsetWidth ?? 0;
      const margin = 8;
      const centered = rect.left + rect.width / 2 - width / 2;
      const left = Math.max(margin, Math.min(centered, window.innerWidth - width - margin));
      setPosition({ left, bottom: window.innerHeight - rect.top + 12 });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!container.current?.contains(target) && !picker.current?.contains(target)) {
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    // The title sits on the wrapper: a disabled button has pointer-events: none.
    <div ref={container} className="relative" title={reason}>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        aria-label={reason ? `Reactions: ${reason}` : "Reactions"}
        aria-expanded={open && !disabled}
        title={reason ?? "Reactions"}
        className="control-btn p-2 @lg:p-2.5 @3xl:p-3.5 rounded-full hover:bg-md-surface-container-highest text-md-on-surface-variant disabled:opacity-30 disabled:pointer-events-none"
      >
        <Smile className="w-4 h-4 @3xl:w-5 @3xl:h-5" />
      </button>
      {open &&
        !disabled &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={picker}
            role="group"
            aria-label="Choose a reaction"
            style={{
              left: position?.left ?? 0,
              bottom: position?.bottom ?? 0,
              visibility: position ? "visible" : "hidden",
            }}
            className="fixed z-[60] flex gap-1 p-2 rounded-2xl border border-md-outline-variant bg-md-surface-container-high shadow-lg"
          >
            {REACTIONS.map(({ emoji, label }) => (
              <button
                key={emoji}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => void sendReaction(emoji)}
                className="p-2 text-2xl rounded-xl hover:bg-md-surface-container-highest focus-visible:outline-2 focus-visible:outline-md-primary"
              >
                <span aria-hidden="true">{emoji}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
