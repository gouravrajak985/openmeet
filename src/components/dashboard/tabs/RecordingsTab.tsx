"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Film, Loader2, Play, Download, Video, Radio, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/dashboard-format";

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
}

const statusLabel: Record<RecordingItem["recordingStatus"], string> = {
  starting: "Starting",
  recording: "Recording",
  ending: "Finishing",
  completed: "Ready",
  failed: "Failed",
  aborted: "Aborted",
};

const statusColor: Record<RecordingItem["recordingStatus"], string> = {
  starting: "bg-yellow-500/20 text-yellow-400",
  recording: "bg-green-500/20 text-green-400",
  ending: "bg-yellow-500/20 text-yellow-400",
  completed: "bg-md-primary/20 text-md-primary",
  failed: "bg-md-error-container text-md-on-error-container",
  aborted: "bg-md-error-container text-md-on-error-container",
};

function formatSecondsDuration(seconds?: number): string {
  if (!seconds) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

export default function RecordingsTab() {
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actingEgressId, setActingEgressId] = useState<string | null>(null);

  const fetchRecordings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/dashboard/recordings");
      const data = await res.json();
      if (data.success && data.data?.recordings) {
        setRecordings(data.data.recordings);
      }
    } catch (error) {
      console.error("Failed to fetch recordings:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchRecordings();
  }, [fetchRecordings]);

  const openRecording = async (egressId: string, mode: "view" | "download") => {
    setActingEgressId(egressId);
    try {
      const res = await fetch(
        `/api/dashboard/recordings/${encodeURIComponent(egressId)}/signed-url?mode=${mode}`,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to open recording");
      }
      window.open(data.data.url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to open recording");
    } finally {
      setActingEgressId(null);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 sm:mb-6 gap-3 flex-wrap">
        <h2 className="text-lg sm:text-xl font-bold text-md-on-surface">
          Recordings
          {recordings.length > 0 && (
            <span className="ml-2 text-sm font-medium text-md-on-surface-variant">
              {recordings.length}
            </span>
          )}
        </h2>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-md-primary" />
        </div>
      ) : recordings.length === 0 ? (
        <div className="text-center py-8 text-sm sm:text-base text-md-on-surface-variant">
          No recordings yet. Recordings started from a meeting or webinar will show up here.
        </div>
      ) : (
        <div className="space-y-2 sm:space-y-3">
          {recordings.map((rec) => {
            const isReady = rec.recordingStatus === "completed" && rec.hasFile;
            const isActing = actingEgressId === rec.egressId;
            const isWebinar = rec.type === "webinar";

            return (
              <div
                key={rec.egressId}
                className="bg-md-surface-container border border-md-outline-variant rounded-xl p-3 sm:p-4"
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <div
                        className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium shrink-0 ${isWebinar ? "bg-md-tertiary/20 text-md-tertiary" : "bg-md-primary/20 text-md-primary"}`}
                      >
                        {isWebinar ? <Radio className="w-3 h-3" /> : <Video className="w-3 h-3" />}
                        <span>{isWebinar ? "Webinar" : "Meet"}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusColor[rec.recordingStatus]}`}
                      >
                        {statusLabel[rec.recordingStatus]}
                      </span>
                      <Link
                        href={`/dashboard/meets/${rec.roomId}`}
                        className="text-xs font-mono text-md-on-surface-variant hover:text-md-primary truncate"
                      >
                        {rec.meetCode}
                      </Link>
                    </div>
                    <p className="text-xs text-md-on-surface-variant">
                      Duration: {formatSecondsDuration(rec.duration)} · Recorded{" "}
                      {formatDateTime(rec.startedAt ?? rec.createdAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isReady ? (
                      <>
                        <button
                          onClick={() => openRecording(rec.egressId, "view")}
                          disabled={isActing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-md-primary text-md-on-primary rounded-lg hover:bg-md-primary-hover transition-colors disabled:opacity-50"
                        >
                          {isActing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          View
                        </button>
                        <button
                          onClick={() => openRecording(rec.egressId, "download")}
                          disabled={isActing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-md-surface-container-high text-md-on-surface rounded-lg hover:bg-md-outline-variant/30 transition-colors disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                      </>
                    ) : rec.recordingStatus === "failed" || rec.recordingStatus === "aborted" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-md-on-surface-variant">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Unavailable
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-md-on-surface-variant">
                        <Film className="w-3.5 h-3.5" />
                        Processing...
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
