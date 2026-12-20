"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Search, Smile } from "lucide-react";
import {
  EMOJIS,
  EMOJI_CATEGORIES,
  EMOJI_CATEGORY_ICONS,
  EMOJI_CATEGORY_LABELS,
  type EmojiCategory,
} from "./emoji-data";
import "./compose.css";

const RECENT_KEY = "om-recent-emoji";
const RECENT_MAX = 16;
// Matches .ep's height in compose.css.
const PANEL_HEIGHT = 380;

function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list)
      ? list.filter((e): e is string => typeof e === "string").slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

// Every emoji, searchable by name, by category, with the ones you used last first. Opens above its button
// (it's used at the bottom of chats) in the colours of the dashboard or of the meeting room.
export default function EmojiPicker({
  onPick,
  variant,
  triggerClassName,
  disabled = false,
  label = "Emoji",
  icon,
}: {
  onPick: (emoji: string) => void;
  variant: "dashboard" | "meet";
  triggerClassName: string;
  disabled?: boolean;
  label?: string;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<EmojiCategory>("smileys");
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    host: Element;
  } | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) return EMOJIS.filter((e) => e.words.includes(q) || e.char === q).map((e) => e.char);
    return EMOJIS.filter((e) => e.category === category).map((e) => e.char);
  }, [query, category]);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = button.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(340, window.innerWidth - 16);
      // On the dashboard it is placed inside the page's root, so it gets the dashboard's colours.
      const host = (variant === "dashboard" && button.current?.closest(".omd")) || document.body;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      // Above the button when it fits (message boxes are at the bottom), otherwise below it.
      const above = rect.top - 8 >= PANEL_HEIGHT || rect.top > window.innerHeight - rect.bottom;
      setPlace(
        above
          ? { left, bottom: window.innerHeight - rect.top + 8, host }
          : { left, top: rect.bottom + 8, host },
      );
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open, variant]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => search.current?.focus());
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setRecent(readRecent());
      setQuery("");
      setActive(0);
    }
    setOpen((value) => !value);
  };

  const pick = (emoji: string) => {
    const next = [emoji, ...readRecent().filter((e) => e !== emoji)].slice(0, RECENT_MAX);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Private mode: no recents.
    }
    onPick(emoji);
    setOpen(false);
    button.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[event.key];
    if (step && shown.length) {
      event.preventDefault();
      setActive((i) => Math.max(0, Math.min(shown.length - 1, i + step)));
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault();
      pick(shown[active]);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={toggle}
      >
        {icon ?? <Smile aria-hidden />}
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={panel}
            className="ep"
            data-variant={variant}
            role="dialog"
            aria-label="Emoji"
            style={{ left: place.left, top: place.top, bottom: place.bottom }}
            onKeyDown={onKeyDown}
          >
            <label className="ep-search">
              <Search aria-hidden />
              <input
                ref={search}
                type="search"
                placeholder="Search emoji"
                aria-label="Search emoji"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
              />
            </label>
            {!query && (
              <div className="ep-tabs" role="tablist" aria-label="Emoji categories">
                {EMOJI_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={c === category}
                    aria-label={EMOJI_CATEGORY_LABELS[c]}
                    title={EMOJI_CATEGORY_LABELS[c]}
                    onClick={() => {
                      setCategory(c);
                      setActive(0);
                    }}
                  >
                    {EMOJI_CATEGORY_ICONS[c]}
                  </button>
                ))}
              </div>
            )}
            <div className="ep-body">
              {!query && recent.length > 0 && (
                <>
                  <p className="ep-h">Recently used</p>
                  <div className="ep-grid">
                    {recent.map((emoji) => (
                      <button
                        key={`r${emoji}`}
                        type="button"
                        aria-label={emoji}
                        onClick={() => pick(emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className="ep-h">{query ? "Results" : EMOJI_CATEGORY_LABELS[category]}</p>
              {shown.length === 0 ? (
                <p className="ep-empty">No emoji match “{query}”.</p>
              ) : (
                <div
                  className="ep-grid"
                  role="listbox"
                  aria-label={query ? "Emoji results" : EMOJI_CATEGORY_LABELS[category]}
                >
                  {shown.map((emoji, i) => (
                    <button
                      key={emoji}
                      type="button"
                      role="option"
                      aria-selected={i === active}
                      data-active={i === active || undefined}
                      aria-label={emoji}
                      onClick={() => pick(emoji)}
                      onMouseEnter={() => setActive(i)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>,
          place.host,
        )}
    </>
  );
}
