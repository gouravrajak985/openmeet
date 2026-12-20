"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// A dropdown for the meeting room: the meeting info (top left), the layout picker (top right) and the
// More menu in the control bar. Like the reactions picker it is rendered on <body> with fixed coordinates,
// because the control bar scrolls sideways on small screens and would clip anything sticking out of it.
export default function MeetMenu({
  label,
  trigger,
  triggerClassName,
  placement = "below",
  align = "start",
  width = 288,
  children,
}: {
  /** Spoken name of the button, and the menu's name. */
  label: string;
  trigger: ReactNode;
  triggerClassName: string;
  /** Below the button (header) or above it (control bar). */
  placement?: "below" | "above";
  align?: "start" | "center" | "end";
  width?: number;
  /** The menu's content; call close() after an item does its job. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(
    null,
  );
  const close = () => setOpen(false);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = button.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 8;
      const wanted =
        align === "start"
          ? rect.left
          : align === "end"
            ? rect.right - width
            : rect.left + rect.width / 2 - width / 2;
      const left = Math.max(margin, Math.min(wanted, window.innerWidth - width - margin));
      setPosition(
        placement === "below"
          ? { left, top: rect.bottom + 8 }
          : { left, bottom: window.innerHeight - rect.top + 12 },
      );
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, placement, align, width]);

  // Closes on a click outside, or Escape (which returns focus to the button).
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        aria-label={label}
        title={label}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            style={{
              position: "fixed",
              width,
              left: position?.left ?? -9999,
              top: position?.top,
              bottom: position?.bottom,
              visibility: position ? "visible" : "hidden",
            }}
            className="z-[90] max-h-[70vh] overflow-y-auto scrollbar-hidden rounded-2xl border border-md-outline-variant/40 bg-md-surface-container p-1.5 text-md-on-surface shadow-xl animate-scale-in"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}

// One row in a meeting room menu.
export function MeetMenuItem({
  icon,
  label,
  hint,
  onClick,
  disabled,
  selected,
  tone,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  selected?: boolean;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        selected
          ? "bg-md-secondary-container text-md-on-secondary-container"
          : tone === "danger"
            ? "text-md-error hover:bg-md-error/10"
            : "hover:bg-md-surface-container-highest"
      }`}
    >
      <span className="flex h-5 w-5 flex-none items-center justify-center">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-[11px] text-md-on-surface-variant">{hint}</span>}
      </span>
    </button>
  );
}
