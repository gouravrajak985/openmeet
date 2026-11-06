"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Mail, Phone, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";

type ListType = "email" | "phone";

interface Entry {
  value: string;
  createdAt: string;
}

interface AllowlistManagerProps {
  webinarId: string;
  /** Which list types apply: phone-only webinars get phones, Google-only emails, either both. */
  registrationMethod?: "google" | "phone" | "either" | null;
  /** The webinar has ended: the list can be viewed but not changed. */
  readOnly: boolean;
  onClose: () => void;
}

/** Shows 98765 43210 for a stored 9876543210. */
function formatValue(type: ListType, value: string) {
  return type === "phone" && /^\d{10}$/.test(value)
    ? `+91 ${value.slice(0, 5)} ${value.slice(5)}`
    : value;
}

/**
 * The webinar's pre-approved emails and phone numbers: people on it are
 * approved as soon as they register. Add by pasting, search, remove one
 * entry or a whole type.
 */
/** The list types a registration method uses (no method: Google, older webinars). */
export function allowedListTypes(method?: string | null): ListType[] {
  if (method === "phone") return ["phone"];
  if (method === "either") return ["email", "phone"];
  return ["email"];
}

export default function AllowlistManager({
  webinarId,
  registrationMethod,
  readOnly,
  onClose,
}: AllowlistManagerProps) {
  const types = allowedListTypes(registrationMethod);
  const [type, setType] = useState<ListType>(types[0]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [counts, setCounts] = useState({ emails: 0, phones: 0 });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const base = `/api/webinar/${encodeURIComponent(webinarId)}/allowlist`;

  const load = useCallback(
    // Callers set `loading` first; the effect must not set state synchronously.
    async (listType: ListType) => {
      try {
        const res = await fetch(`${base}?entries=${listType}`, { credentials: "include" });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Could not load the list");
        setEntries(data.data.entries ?? []);
        setCounts(data.data.stats ?? { emails: 0, phones: 0 });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not load the list");
      } finally {
        setLoading(false);
      }
    },
    [base],
  );

  useEffect(() => {
    // State is only set after the fetch resolves (same pattern as the registrations page).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(type);
  }, [load, type]);

  // Esc closes the window.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, "");
    if (!q) return entries;
    return entries.filter((e) => e.value.toLowerCase().includes(q));
  }, [entries, query]);

  const switchType = (next: ListType) => {
    if (next !== type) setLoading(true);
    setType(next);
    setQuery("");
    setPasted("");
    setConfirmClear(false);
  };

  const add = async () => {
    if (!pasted.trim()) return;
    setAdding(true);
    try {
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type, values: pasted }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.errors?.[0]?.message || "Could not add to the list");
      }
      const { added, duplicates } = data.data;
      toast.success(
        duplicates > 0
          ? `Added ${added}. ${duplicates} ${duplicates === 1 ? "was" : "were"} already on the list.`
          : `Added ${added} to the list`,
      );
      setPasted("");
      setLoading(true);
      await load(type);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add to the list");
    } finally {
      setAdding(false);
    }
  };

  const remove = async (value: string) => {
    setRemoving(value);
    try {
      const res = await fetch(`${base}?type=${type}&value=${encodeURIComponent(value)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not remove it");
      setEntries((list) => list.filter((e) => e.value !== value));
      setCounts(data.data.stats);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove it");
    } finally {
      setRemoving(null);
    }
  };

  const clearType = async () => {
    setRemoving("*");
    try {
      const res = await fetch(`${base}?type=${type}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not clear the list");
      toast.success(
        `Removed ${data.data.deleted} ${type === "email" ? "emails" : "phone numbers"}`,
      );
      setEntries([]);
      setCounts(data.data.stats);
      setConfirmClear(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear the list");
    } finally {
      setRemoving(null);
    }
  };

  const count = type === "email" ? counts.emails : counts.phones;
  const noun = type === "email" ? "email" : "phone number";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="allowlist-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-md-outline-variant bg-md-surface-container"
      >
        <div className="flex items-start justify-between gap-4 border-b border-md-outline-variant p-5">
          <div>
            <h2 id="allowlist-title" className="text-lg font-semibold text-md-on-surface">
              Pre-approved list
            </h2>
            <p className="mt-0.5 text-sm text-md-on-surface-variant">
              {readOnly
                ? "This webinar has ended, so the list can't be changed."
                : "People on this list are approved as soon as they register."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 hover:bg-md-surface-container-high"
          >
            <X className="h-5 w-5 text-md-on-surface-variant" />
          </button>
        </div>

        {/* Tabs: only the list types this webinar's registration uses */}
        <div className="flex gap-2 px-5 pt-4" role="tablist">
          {(
            [
              ["email", Mail, "Emails", counts.emails],
              ["phone", Phone, "Phone numbers", counts.phones],
            ] as const
          )
            .filter(([key]) => types.includes(key))
            .map(([key, Icon, label, n]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={type === key}
                onClick={() => switchType(key)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  type === key
                    ? "bg-md-primary text-md-on-primary"
                    : "border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
                <span className={type === key ? "opacity-80" : "text-md-on-surface-variant"}>
                  {n}
                </span>
              </button>
            ))}
        </div>

        {/* Add */}
        {!readOnly && (
          <div className="px-5 pt-4">
            <label htmlFor="allowlist-add" className="text-sm font-medium text-md-on-surface">
              Add {type === "email" ? "emails" : "phone numbers"}
            </label>
            <textarea
              id="allowlist-add"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={3}
              placeholder={
                type === "email"
                  ? "Paste emails, one per line or separated by commas"
                  : "Paste Indian mobile numbers, one per line or separated by commas"
              }
              className="mt-1.5 w-full resize-y rounded-lg border border-md-outline-variant bg-md-surface px-3 py-2 font-mono text-sm text-md-on-surface placeholder:font-sans placeholder:text-md-on-surface-variant/60 focus:border-md-primary focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-xs text-md-on-surface-variant">
                {type === "phone"
                  ? "+91, spaces and a leading 0 are removed. Invalid lines are skipped."
                  : "Invalid emails are skipped. Duplicates are added once."}
              </p>
              <button
                type="button"
                onClick={add}
                disabled={adding || !pasted.trim()}
                className="inline-flex shrink-0 items-center gap-2 rounded-full bg-md-primary px-4 py-2 text-sm font-medium text-md-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {adding && <Loader2 className="h-4 w-4 animate-spin" />}
                Add to list
              </button>
            </div>
          </div>
        )}

        {/* List */}
        <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 pt-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-md-on-surface-variant" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${count} ${count === 1 ? noun : `${noun}s`}`}
                aria-label={`Search the ${noun} list`}
                className="w-full rounded-lg border border-md-outline-variant bg-md-surface py-2 pl-9 pr-3 text-sm text-md-on-surface placeholder:text-md-on-surface-variant/60 focus:border-md-primary focus:outline-none"
              />
            </div>
            {!readOnly && count > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="shrink-0 rounded-full px-3 py-2 text-sm text-md-error hover:bg-md-error/10"
              >
                Remove all
              </button>
            )}
          </div>

          {confirmClear && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-md-error/40 bg-md-error/10 px-3 py-2.5 text-sm">
              <span className="text-md-on-surface">
                Remove all {count} {count === 1 ? noun : `${noun}s`} from the list?
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-full px-3 py-1.5 text-md-on-surface hover:bg-md-surface-container-high"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={clearType}
                  disabled={removing === "*"}
                  className="inline-flex items-center gap-1.5 rounded-full bg-md-error px-3 py-1.5 font-medium text-md-on-error disabled:opacity-50"
                >
                  {removing === "*" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Remove all
                </button>
              </span>
            </div>
          )}

          <div className="mt-3 min-h-[160px] flex-1 overflow-y-auto rounded-lg border border-md-outline-variant">
            {loading ? (
              <div className="flex h-40 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-md-primary" />
              </div>
            ) : visible.length === 0 ? (
              <p className="flex h-40 items-center justify-center px-6 text-center text-sm text-md-on-surface-variant">
                {entries.length === 0
                  ? readOnly
                    ? `No ${noun}s were on the list.`
                    : `No ${noun}s yet. Paste some above to pre-approve them.`
                  : `No ${noun} matches "${query}".`}
              </p>
            ) : (
              <ul>
                {visible.map((entry) => (
                  <li
                    key={entry.value}
                    className="flex items-center justify-between gap-3 border-b border-md-outline-variant px-3 py-2 last:border-0"
                  >
                    <span className="truncate font-mono text-sm text-md-on-surface">
                      {formatValue(type, entry.value)}
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => remove(entry.value)}
                        disabled={removing === entry.value}
                        aria-label={`Remove ${formatValue(type, entry.value)}`}
                        title="Remove from list"
                        className="shrink-0 rounded-lg p-1.5 text-md-on-surface-variant hover:bg-md-error/10 hover:text-md-error disabled:opacity-50"
                      >
                        {removing === entry.value ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {visible.length > 0 && query && (
            <p className="mt-2 text-xs text-md-on-surface-variant">
              Showing {visible.length} of {entries.length}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
