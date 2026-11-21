"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowRight, X } from "lucide-react";

/**
 * Pulls the meeting code out of whatever was pasted: a bare code, or a full
 * meeting link (http://…/meet/<code>#token=…). Returns null if it can't be a code.
 */
export function parseMeetingCode(input: string): string | null {
  let value = input.trim();
  if (!value) return null;
  const fromLink = value.match(/\/meet\/([^/?#\s]+)/i);
  if (fromLink) value = decodeURIComponent(fromLink[1]);
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(value)) return null;
  // Meeting codes are ULIDs, stored in upper case; accept them typed in any case.
  return /^[0-9A-HJKMNP-TV-Z]{26}$/i.test(value) ? value.toUpperCase() : value;
}

export default function JoinMeetingButton({
  className,
  label = "Join now",
}: {
  className: string;
  label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => {
    setOpen(false);
    setError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = parseMeetingCode(value);
    if (!code) {
      setError("That doesn't look like a meeting code. Check it and try again.");
      return;
    }
    setJoining(true);
    router.push(`/meet/${encodeURIComponent(code)}`);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {label}
      </button>

      {/* Portalled to <body>: the landing header uses backdrop-blur, which would
          otherwise trap this fixed overlay inside the 72px header. */}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in"
            onClick={close}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="join-title"
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md rounded-3xl border border-md-outline-variant bg-md-surface-container-high p-6 text-left text-md-on-surface shadow-2xl animate-scale-in sm:p-8"
            >
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-md-on-surface-variant transition-colors hover:bg-md-surface-container-highest hover:text-md-on-surface"
              >
                <X className="h-5 w-5" />
              </button>
              <h2 id="join-title" className="font-display text-3xl">
                Join a meeting
              </h2>
              <p className="mt-2 text-sm text-md-on-surface-variant">
                Enter the meeting code, or paste the link your host shared.
              </p>
              <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
                <label htmlFor="meeting-code" className="sr-only">
                  Meeting code or link
                </label>
                <input
                  ref={inputRef}
                  id="meeting-code"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. 01M7YXNM3PKPJK2P8Q91CYWJKA"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-invalid={!!error}
                  aria-describedby={error ? "meeting-code-error" : undefined}
                  className="w-full rounded-2xl border border-md-outline-variant bg-md-surface-container px-4 py-3.5 font-mono text-base tracking-wide text-md-on-surface outline-none transition-colors placeholder:font-sans placeholder:tracking-normal placeholder:text-md-on-surface-variant/70 focus:border-md-primary"
                />
                {error && (
                  <p id="meeting-code-error" role="alert" className="text-sm text-md-error">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={!value.trim() || joining}
                  className="mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-md-primary px-6 py-3 text-base font-medium text-md-on-primary transition-[transform,background-color,opacity] duration-150 hover:bg-md-primary-hover active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none"
                >
                  {joining ? "Joining…" : "Join"}
                  {!joining && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
