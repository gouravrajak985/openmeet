"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, Check, Loader2, Search, Users, Square, type LucideIcon } from "lucide-react";
import { formatRelativeTime, formatDuration, formatDateTime } from "@/lib/dashboard-format";
import {
  ConfirmDialog,
  EmptyState,
  ListSkeleton,
  SectionLabel,
  StatusBadge,
  buttonStyles,
  copyText,
} from "@/components/dashboard/ui";

export interface MeetHistoryItem {
  meetCode: string;
  roomId: string;
  type: "meet" | "webinar";
  joinType?: "anonymous" | "registered" | null;
  registrationMethod?: "google" | "phone" | "either" | null;
  status: "scheduled" | "active" | "ended";
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  /** Present only in the admin's global view — who created this session. */
  creator?: { name: string; email: string } | null;
}

const registrationLabel = {
  google: "Google sign-up",
  phone: "Phone sign-up",
  either: "Google or phone sign-up",
} as const;

function accessLabel(item: MeetHistoryItem): string | null {
  if (item.type !== "webinar") return null;
  if (item.joinType !== "registered") return "Open to anyone with the link";
  return `Approval required · ${registrationLabel[item.registrationMethod ?? "google"]}`;
}

interface SessionListProps {
  sessions: MeetHistoryItem[];
  isLoading: boolean;
  /** "meeting" or "webinar", used in copy. */
  noun: string;
  emptyIcon: LucideIcon;
  emptyDescription: string;
  emptyAction?: ReactNode;
  onEnd: (meetCode: string) => Promise<void>;
}

function SessionRow({
  item,
  noun,
  onRequestEnd,
  isEnding,
}: {
  item: MeetHistoryItem;
  noun: string;
  onRequestEnd: (item: MeetHistoryItem) => void;
  isEnding: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const isRegistered = item.type === "webinar" && item.joinType === "registered";
  const access = accessLabel(item);

  const handleCopy = async () => {
    const ok = await copyText(`${window.location.origin}/meet/${item.roomId}`);
    if (!ok) {
      toast.error("Couldn't copy the link. Open the details to copy it manually.");
      return;
    }
    setCopied(true);
    toast.success("Join link copied");
    setTimeout(() => setCopied(false), 2000);
  };

  const timing =
    item.status === "ended"
      ? `Ran ${formatDuration(item.startedAt, item.endedAt)}`
      : item.status === "active"
        ? `Live for ${formatDuration(item.startedAt, null)}`
        : `Created ${formatRelativeTime(item.createdAt).replace("Just now", "just now")}`;

  return (
    <li className="group relative flex items-center gap-3 sm:gap-4 px-4 py-3.5 border-b border-md-outline-variant last:border-b-0 hover:bg-md-surface-container-high/60 transition-colors">
      <div className="w-24 shrink-0 hidden sm:block">
        <StatusBadge status={item.status} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Link
            href={`/dashboard/meets/${item.roomId}`}
            className="font-mono text-sm sm:text-[15px] font-medium text-md-on-surface truncate after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {item.meetCode}
          </Link>
          <span className="sm:hidden">
            <StatusBadge status={item.status} />
          </span>
          {item.creator && (
            <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium bg-md-surface-container-high text-md-on-surface-variant truncate max-w-[10rem]">
              {item.creator.name}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-md-on-surface-variant truncate">
          <span title={formatDateTime(item.startedAt ?? item.createdAt)}>{timing}</span>
          {access && <span className="hidden md:inline"> · {access}</span>}
        </p>
      </div>

      {/* relative + z-10 lifts the actions above the row-wide link */}
      <div className="relative z-10 flex items-center gap-1 shrink-0">
        {isRegistered && item.status !== "ended" && (
          <Link
            href={`/dashboard/webinar/${item.roomId}/registrations`}
            className={`${buttonStyles.ghost} hidden sm:inline-flex`}
          >
            <Users className="w-4 h-4" />
            Registrations
          </Link>
        )}
        {item.status !== "ended" && (
          <button
            type="button"
            onClick={handleCopy}
            className={buttonStyles.icon}
            aria-label={`Copy join link for ${item.meetCode}`}
            title="Copy join link"
          >
            {copied ? <Check className="w-4 h-4 text-md-primary" /> : <Copy className="w-4 h-4" />}
          </button>
        )}
        {item.status === "active" && (
          <button
            type="button"
            onClick={() => onRequestEnd(item)}
            disabled={isEnding}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-md-error hover:bg-md-error/10 transition-colors disabled:opacity-50"
            aria-label={`End ${noun} ${item.meetCode}`}
          >
            {isEnding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            End
          </button>
        )}
      </div>
    </li>
  );
}

export default function SessionList({
  sessions,
  isLoading,
  noun,
  emptyIcon,
  emptyDescription,
  emptyAction,
  onEnd,
}: SessionListProps) {
  const [query, setQuery] = useState("");
  const [pendingEnd, setPendingEnd] = useState<MeetHistoryItem | null>(null);
  const [endingCode, setEndingCode] = useState<string | null>(null);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? sessions.filter(
          (s) => s.meetCode.toLowerCase().includes(q) || s.roomId.toLowerCase().includes(q),
        )
      : sessions;
    return [
      { key: "active", label: "Live now", items: filtered.filter((s) => s.status === "active") },
      {
        key: "scheduled",
        label: "Not started",
        items: filtered.filter((s) => s.status === "scheduled"),
      },
      { key: "ended", label: "Past", items: filtered.filter((s) => s.status === "ended") },
    ].filter((g) => g.items.length > 0);
  }, [sessions, query]);

  const confirmEnd = async () => {
    if (!pendingEnd) return;
    setEndingCode(pendingEnd.meetCode);
    try {
      await onEnd(pendingEnd.meetCode);
      setPendingEnd(null);
    } finally {
      setEndingCode(null);
    }
  };

  if (isLoading) return <ListSkeleton />;

  if (sessions.length === 0) {
    return (
      <EmptyState
        icon={emptyIcon}
        title={`No ${noun}s yet`}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div>
      {sessions.length > 5 && (
        <div className="relative mb-5 max-w-sm">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-md-on-surface-variant pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${noun}s by code`}
            aria-label={`Search ${noun}s by code`}
            className="w-full pl-10 pr-4 py-2 rounded-full bg-md-surface-container border border-md-outline-variant text-sm text-md-on-surface placeholder:text-md-on-surface-variant focus:outline-none focus:border-md-primary"
          />
        </div>
      )}

      {groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-md-on-surface-variant">
          No {noun}s match “{query}”.
        </p>
      ) : (
        <div className="space-y-7">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <SectionLabel count={group.items.length}>{group.label}</SectionLabel>
              <ul className="rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
                {group.items.map((item) => (
                  <SessionRow
                    key={item.roomId}
                    item={item}
                    noun={noun}
                    onRequestEnd={setPendingEnd}
                    isEnding={endingCode === item.meetCode}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={pendingEnd !== null}
        title={`End this ${noun}?`}
        description={`Everyone in ${pendingEnd?.meetCode ?? "the room"} will be disconnected right away. This can't be undone.`}
        confirmLabel={`End ${noun}`}
        isPending={endingCode !== null}
        onConfirm={confirmEnd}
        onCancel={() => setPendingEnd(null)}
      />
    </div>
  );
}
