"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Film, Loader2, Play, Download, Video, Radio, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime, formatSecondsDuration } from "@/lib/dashboard-format";
import { EmptyState, ListSkeleton, PageHeader, buttonStyles } from "@/components/dashboard/ui";

interface RecordingItem {
  egressId: string;
  roomId: string;
  meetCode: string;
  type: "meet" | "webinar";
  recordingStatus: "starting" | "recording" | "ending" | "completed" | "failed" | "aborted";
  duration?: number;
  startedAt?: string;
  endedAt?: string;
  createdAt: string;
  hasFile: boolean;
  creator?: { name: string; email: string } | null;
}

type Filter = "all" | "ready" | "processing" | "failed";

function bucket(rec: RecordingItem): Exclude<Filter, "all"> {
  if (rec.recordingStatus === "completed" && rec.hasFile) return "ready";
  if (rec.recordingStatus === "failed" || rec.recordingStatus === "aborted") return "failed";
  return "processing";
}

const statusText: Record<RecordingItem["recordingStatus"], string> = {
  starting: "Starting",
  recording: "Recording now",
  ending: "Finishing up",
  completed: "Ready",
  failed: "Failed",
  aborted: "Stopped early",
};

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
];

export default function RecordingsTab({ isAdmin = false }: { isAdmin?: boolean }) {
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actingEgressId, setActingEgressId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const fetchRecordings = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/recordings");
      const data = await res.json();
      if (data.success && data.data?.recordings) {
        setRecordings(data.data.recordings);
      }
    } catch (error) {
      console.error("Failed to fetch recordings:", error);
      toast.error("Couldn't load your recordings. Refresh the page to try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchRecordings();
  }, [fetchRecordings]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: recordings.length,
      ready: 0,
      processing: 0,
      failed: 0,
    };
    recordings.forEach((r) => (c[bucket(r)] += 1));
    return c;
  }, [recordings]);

  const visible = filter === "all" ? recordings : recordings.filter((r) => bucket(r) === filter);

  const openRecording = async (egressId: string, mode: "view" | "download") => {
    setActingEgressId(egressId);
    try {
      const res = await fetch(
        `/api/dashboard/recordings/${encodeURIComponent(egressId)}/signed-url?mode=${mode}`,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Couldn't open the recording");
      }
      window.open(data.data.url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't open the recording");
    } finally {
      setActingEgressId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Recordings"
        description={
          isAdmin
            ? "Recordings from every meeting and webinar across all users."
            : "Recordings from all your meetings and webinars."
        }
      />

      {isLoading ? (
        <ListSkeleton />
      ) : recordings.length === 0 ? (
        <EmptyState
          icon={Film}
          title="No recordings yet"
          description="Start recording from inside a meeting or webinar. Each recording shows up here and is ready to watch once processing finishes."
        />
      ) : (
        <>
          <div
            role="group"
            aria-label="Filter recordings"
            className="flex gap-1.5 mb-5 overflow-x-auto no-scrollbar"
          >
            {FILTERS.map((f) => {
              const selected = filter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFilter(f.value)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                    selected
                      ? "bg-md-on-surface text-md-surface border-md-on-surface"
                      : "border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container-high"
                  }`}
                >
                  {f.label}
                  <span className={`text-xs tabular-nums ${selected ? "opacity-70" : ""}`}>
                    {counts[f.value]}
                  </span>
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-md-on-surface-variant">
              No recordings in this group.
            </p>
          ) : (
            <ul className="rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
              {visible.map((rec) => {
                const state = bucket(rec);
                const isActing = actingEgressId === rec.egressId;
                const TypeIcon = rec.type === "webinar" ? Radio : Video;

                return (
                  <li
                    key={rec.egressId}
                    className="flex items-center gap-3 sm:gap-4 px-4 py-3.5 border-b border-md-outline-variant last:border-b-0"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        state === "ready"
                          ? "bg-md-primary/15 text-md-primary"
                          : "bg-md-surface-container-high text-md-on-surface-variant"
                      }`}
                    >
                      <TypeIcon className="w-5 h-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/dashboard/meets/${rec.roomId}`}
                          className="font-mono text-sm font-medium text-md-on-surface hover:text-md-primary truncate"
                        >
                          {rec.meetCode}
                        </Link>
                        <span className="text-xs text-md-on-surface-variant">
                          {formatSecondsDuration(rec.duration)}
                        </span>
                        {rec.creator && (
                          <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium bg-md-surface-container-high text-md-on-surface-variant truncate max-w-[9rem]">
                            {rec.creator.name}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-md-on-surface-variant truncate">
                        {state === "ready" ? (
                          <>Recorded {formatDateTime(rec.startedAt ?? rec.createdAt)}</>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 ${state === "failed" ? "text-md-error" : ""}`}
                          >
                            {state === "failed" ? (
                              <AlertCircle className="w-3.5 h-3.5" />
                            ) : (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            {statusText[rec.recordingStatus]}
                            {state === "processing" && rec.recordingStatus === "completed"
                              ? " · preparing file"
                              : ""}
                          </span>
                        )}
                      </p>
                    </div>

                    {state === "ready" && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => openRecording(rec.egressId, "view")}
                          disabled={isActing}
                          className={`${buttonStyles.secondary} px-3 py-1.5`}
                        >
                          {isActing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Play className="w-4 h-4" />
                          )}
                          <span className="hidden sm:inline">Watch</span>
                        </button>
                        <button
                          onClick={() => openRecording(rec.egressId, "download")}
                          disabled={isActing}
                          className={buttonStyles.icon}
                          aria-label={`Download recording of ${rec.meetCode}`}
                          title="Download"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
