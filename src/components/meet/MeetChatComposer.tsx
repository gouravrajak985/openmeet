"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AtSign, Bold, Code, Italic, Link2, List, Send, Strikethrough, Type } from "lucide-react";
import EmojiPicker from "@/components/compose/EmojiPicker";
import {
  applyFormat,
  insertAt,
  insertMentionTrigger,
  shortcutFormat,
  type Edit,
  type FormatKind,
} from "@/components/compose/text-format";

const FORMAT_BUTTONS: { kind: FormatKind; label: string; icon: typeof Bold }[] = [
  { kind: "bold", label: "Bold (Ctrl+B)", icon: Bold },
  { kind: "italic", label: "Italic (Ctrl+I)", icon: Italic },
  { kind: "strike", label: "Strikethrough (Ctrl+Shift+X)", icon: Strikethrough },
  { kind: "code", label: "Code (Ctrl+E)", icon: Code },
  { kind: "link", label: "Link (Ctrl+K)", icon: Link2 },
  { kind: "list", label: "List", icon: List },
];

const TOOL =
  "flex h-8 w-8 items-center justify-center rounded-lg text-md-on-surface-variant transition-colors hover:bg-md-surface-container-highest hover:text-md-on-surface disabled:opacity-40 aria-pressed:bg-md-secondary-container aria-pressed:text-md-on-secondary-container aria-expanded:bg-md-secondary-container aria-expanded:text-md-on-secondary-container";

// The meeting room's message box: formatting, every emoji, @mentions of people in the call, Enter to send.
export default function MeetChatComposer({
  value,
  onChange,
  onSend,
  people,
  placeholder,
  disabled,
  canSend,
  sendLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  // Names of the other people in the call, for @mentions.
  people: string[];
  placeholder: string;
  disabled: boolean;
  canSend: boolean;
  sendLabel: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<{ start: number; end: number } | null>(null);
  const [formatting, setFormatting] = useState(false);
  const [suggest, setSuggest] = useState<{ query: string; start: number; active: number } | null>(
    null,
  );
  const matches = suggest
    ? people.filter((name) => name.toLowerCase().includes(suggest.query.toLowerCase())).slice(0, 6)
    : [];

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !box.current) return;
    box.current.focus();
    box.current.setSelectionRange(pendingCaret.current.start, pendingCaret.current.end);
    pendingCaret.current = null;
  }, [value]);

  const applyEdit = (edit: Edit) => {
    pendingCaret.current = { start: edit.start, end: edit.end };
    onChange(edit.text);
  };
  const selection = () => ({
    start: box.current?.selectionStart ?? value.length,
    end: box.current?.selectionEnd ?? value.length,
  });

  const typed = (next: string, caret: number) => {
    onChange(next);
    const at = /(^|\s)@([^\s@]{0,30})$/.exec(next.slice(0, caret));
    setSuggest(at ? { query: at[2], start: caret - at[2].length - 1, active: 0 } : null);
  };
  const pick = (name: string) => {
    if (!suggest) return;
    const caret = box.current?.selectionStart ?? value.length;
    const end = suggest.start + name.length + 2;
    pendingCaret.current = { start: end, end };
    onChange(`${value.slice(0, suggest.start)}@${name} ${value.slice(caret)}`);
    setSuggest(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest && matches.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setSuggest({
          ...suggest,
          active: (suggest.active + step + matches.length) % matches.length,
        });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(matches[suggest.active]);
        return;
      }
      if (event.key === "Escape") {
        setSuggest(null);
        return;
      }
    }
    const shortcut = shortcutFormat(event);
    if (shortcut) {
      event.preventDefault();
      const { start, end } = selection();
      applyEdit(applyFormat(value, start, end, shortcut));
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) onSend();
    }
  };

  return (
    <div className="relative">
      {suggest && matches.length > 0 && (
        <ul
          role="listbox"
          aria-label="Mention someone"
          className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-xs rounded-xl border border-md-outline-variant/40 bg-md-surface-container p-1 shadow-xl"
        >
          {matches.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                role="option"
                aria-selected={i === suggest.active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(name)}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-md-on-surface ${i === suggest.active ? "bg-md-secondary-container" : "hover:bg-md-surface-container-highest"}`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-md-primary/20 text-[11px] font-semibold text-md-primary">
                  {name.slice(0, 1).toUpperCase()}
                </span>
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-2xl border border-md-outline-variant/50 bg-md-surface transition-colors focus-within:border-md-primary/60">
        <textarea
          ref={box}
          rows={1}
          disabled={disabled}
          aria-label="Chat message"
          placeholder={placeholder}
          maxLength={2000}
          value={value}
          onChange={(event) => typed(event.target.value, event.target.selectionStart)}
          onKeyDown={onKeyDown}
          // Hide suggestions only if focus really left (toolbar buttons hand it straight back).
          onBlur={() =>
            setTimeout(() => document.activeElement !== box.current && setSuggest(null), 120)
          }
          className="block max-h-40 min-h-[40px] w-full resize-none bg-transparent px-3.5 pb-1 pt-2.5 text-sm text-md-on-surface outline-none placeholder:text-md-on-surface-variant/60 disabled:opacity-50 [field-sizing:content]"
        />
        <div
          className="flex flex-wrap items-center gap-0.5 px-1.5 pb-1.5"
          role="toolbar"
          aria-label="Message tools"
        >
          <button
            type="button"
            className={TOOL}
            aria-label="Formatting"
            title="Formatting"
            aria-pressed={formatting}
            disabled={disabled}
            onClick={() => setFormatting((v) => !v)}
          >
            <Type className="h-4 w-4" />
          </button>
          {formatting && (
            <span className="flex items-center gap-0.5 border-x border-md-outline-variant/40 px-0.5">
              {FORMAT_BUTTONS.map(({ kind, label, icon: Icon }) => (
                <button
                  key={kind}
                  type="button"
                  className={TOOL}
                  aria-label={label}
                  title={label}
                  disabled={disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const { start, end } = selection();
                    applyEdit(applyFormat(value, start, end, kind));
                  }}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </span>
          )}
          <EmojiPicker
            variant="meet"
            triggerClassName={TOOL}
            disabled={disabled}
            icon={undefined}
            onPick={(emoji) => {
              const { start, end } = selection();
              applyEdit(insertAt(value, start, end, emoji));
            }}
          />
          <button
            type="button"
            className={TOOL}
            aria-label="Mention someone"
            title="Mention someone"
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const { start, end } = selection();
              const edit = insertMentionTrigger(value, start, end);
              applyEdit(edit);
              setSuggest({ query: "", start: edit.start - 1, active: 0 });
            }}
          >
            <AtSign className="h-4 w-4" />
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            aria-label={sendLabel}
            title={`${sendLabel} (Enter)`}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-md-primary text-md-on-primary transition-[colors,transform] hover:bg-md-primary-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
