"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, X, ChevronDown, Loader2, UserRoundPlus } from "lucide-react";
import { getAvatarUrl } from "@/lib/avatar";

interface PendingRegistration {
  id: string;
  userId: string;
  name: string;
  email: string;
  registeredAt: string;
}

const POLL_INTERVAL_MS = 15_000;

/**
 * Pending registrations for a registration-required webinar. The API only
 * answers the webinar's creator (session cookie + ownership check), so for
 * anyone else this section stays hidden.
 */
export default function WebinarRequestsSection({
  webinarId,
  searchQuery,
}: {
  webinarId: string;
  searchQuery: string;
}) {
  const [requests, setRequests] = useState<PendingRegistration[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/webinar/${encodeURIComponent(webinarId)}/registrations?status=pending`,
        { cache: "no-store" },
      );
      if (response.status === 401 || response.status === 403) {
        setAllowed(false);
        return;
      }
      const result = await response.json();
      if (response.ok && result.success) {
        setRequests(result.data.registrations);
      }
    } catch {
      // Network hiccup — keep the last list and retry on the next poll.
    } finally {
      setLoaded(true);
    }
  }, [webinarId]);

  useEffect(() => {
    if (!allowed) return;
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_INTERVAL_MS);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [allowed, load]);

  async function decide(registration: PendingRegistration, action: "approve" | "reject") {
    if (busyIds.has(registration.id)) return;
    setBusyIds((s) => new Set(s).add(registration.id));
    try {
      const response = await fetch(
        `/api/webinar/${encodeURIComponent(webinarId)}/registrations/${encodeURIComponent(registration.id)}/${action}`,
        { method: "POST" },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        throw new Error(result.message || result.error || `Could not ${action} request`);
      }
      setRequests((list) => list.filter((r) => r.id !== registration.id));
      toast.success(
        action === "approve"
          ? `${registration.name} can now join`
          : `${registration.name}'s request was declined`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not ${action} request`);
    } finally {
      setBusyIds((s) => {
        const next = new Set(s);
        next.delete(registration.id);
        return next;
      });
    }
  }

  if (!allowed || !loaded) return null;

  const query = searchQuery.toLowerCase().trim();
  const visible = query
    ? requests.filter(
        (r) => r.name.toLowerCase().includes(query) || r.email.toLowerCase().includes(query),
      )
    : requests;

  if (query && visible.length === 0) return null;

  return (
    <section>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-md-on-surface-variant hover:text-md-on-surface"
      >
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${expanded ? "" : "-rotate-90"}`}
        />
        <UserRoundPlus className="w-3.5 h-3.5" />
        Requests to attend
        <span
          className={`ml-auto min-w-5 px-1.5 rounded-full text-[10px] leading-5 text-center ${
            requests.length > 0
              ? "bg-md-primary text-md-on-primary"
              : "bg-md-surface-variant text-md-on-surface-variant"
          }`}
        >
          {requests.length}
        </span>
      </button>

      {expanded && (
        <div className="mt-0.5">
          {visible.length === 0 ? (
            <p className="px-2 py-2 text-[11px] text-md-on-surface-variant">No pending requests</p>
          ) : (
            visible.map((r) => {
              const busy = busyIds.has(r.id);
              return (
                <div
                  key={r.id}
                  className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-md-surface-variant/40"
                >
                  <img
                    src={getAvatarUrl(r.name, r.userId)}
                    alt=""
                    className="w-7 h-7 rounded-full flex-shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-md-on-surface truncate">{r.name}</p>
                    <p className="text-[10px] text-md-on-surface-variant truncate">{r.email}</p>
                  </div>
                  {busy ? (
                    <Loader2 className="w-4 h-4 mx-2 animate-spin text-md-on-surface-variant" />
                  ) : (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => void decide(r, "reject")}
                        title="Decline"
                        aria-label={`Decline ${r.name}`}
                        className="w-7 h-7 rounded-md flex items-center justify-center text-md-error hover:bg-md-error/10"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void decide(r, "approve")}
                        title="Accept"
                        aria-label={`Accept ${r.name}`}
                        className="w-7 h-7 rounded-md flex items-center justify-center bg-md-primary/10 text-md-primary hover:bg-md-primary/20"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
