"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Video,
  ArrowLeft,
  Copy,
  CheckCircle,
  Loader2,
  Square,
  Clock,
  Play,
  ExternalLink,
  Radio,
  Users,
  Link2,
  CalendarClock,
  Settings2,
  RefreshCw,
  Film,
  Download,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { formatDateTime, formatDuration } from "@/lib/dashboard-format";

interface SessionRecording {
  egressId: string;
  recordingStatus: "starting" | "recording" | "ending" | "completed" | "failed" | "aborted";
  duration?: number;
  startedAt?: string;
  endedAt?: string;
  createdAt: string;
  hasFile: boolean;
}

const recordingStatusLabel: Record<SessionRecording["recordingStatus"], string> = {
  starting: "Starting",
  recording: "Recording",
  ending: "Finishing",
  completed: "Ready",
  failed: "Failed",
  aborted: "Aborted",
};

function formatSecondsDuration(seconds?: number): string {
  if (!seconds) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

interface MeetDetails {
  meetCode: string;
  roomId: string;
  type: "meet" | "webinar";
  joinType?: "anonymous" | "registered" | null;
  registrationMethod?: "google" | "phone" | "either" | null;
  status: "scheduled" | "active" | "ended";
  startUrl: string;
  joinUrl: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

/** How attendees register for a registered webinar (no value: Google, older webinars). */
const registrationMethodLabel = {
  google: "Google sign-in",
  phone: "Phone OTP (+91)",
  either: "Google or phone OTP",
} as const;

const joinHint = {
  google: "Participants sign in with Google, register, and wait for your approval.",
  phone:
    "Participants verify an Indian mobile number with a 6-digit OTP, then wait for your approval.",
  either: "Participants choose Google sign-in or a phone OTP, then wait for your approval.",
} as const;

const statusConfig = {
  scheduled: { label: "Scheduled", color: "bg-yellow-500/20 text-yellow-400", icon: Clock },
  active: { label: "Live", color: "bg-green-500/20 text-green-400", icon: Play },
  ended: {
    label: "Ended",
    color: "bg-md-outline-variant/30 text-md-on-surface-variant",
    icon: Square,
  },
};

function Card({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Video;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-md-on-surface mb-4">
        <Icon className="w-4 h-4 text-md-on-surface-variant" />
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function MeetDetailPage() {
  const params = useParams();
  const router = useRouter();
  const meetId = params.meetId as string;

  const [meet, setMeet] = useState<MeetDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isEnding, setIsEnding] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [recordings, setRecordings] = useState<SessionRecording[]>([]);
  const [isLoadingRecordings, setIsLoadingRecordings] = useState(true);
  const [actingEgressId, setActingEgressId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadRecordings() {
      try {
        const res = await fetch(`/api/dashboard/meets/${meetId}/recordings`);
        const data = await res.json();
        if (cancelled) return;
        if (data.success && data.data?.recordings) {
          setRecordings(data.data.recordings);
        }
      } catch (err) {
        console.error("Failed to fetch recordings:", err);
      } finally {
        if (!cancelled) setIsLoadingRecordings(false);
      }
    }
    loadRecordings();
    return () => {
      cancelled = true;
    };
  }, [meetId]);

  useEffect(() => {
    let cancelled = false;
    async function loadMeet() {
      try {
        const res = await fetch(`/api/dashboard/meets/${meetId}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.success) {
          throw new Error(data.message || "Failed to fetch meet");
        }
        setMeet(data.data);
        setLastRefreshed(new Date());
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to fetch meet");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }
    loadMeet();
    return () => {
      cancelled = true;
    };
  }, [meetId]);

  const handleRefreshUrl = async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch(`/api/dashboard/meets/${meetId}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to refresh");
      }
      setMeet(data.data);
      setLastRefreshed(new Date());
      toast.success("Host URL refreshed with new token");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to refresh URL");
    } finally {
      setIsRefreshing(false);
    }
  };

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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open recording");
    } finally {
      setActingEgressId(null);
    }
  };

  const copyToClipboard = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success("Copied to clipboard!");
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  const handleEndMeet = async () => {
    setIsEnding(true);
    try {
      const res = await fetch(`/api/dashboard/meets/${meetId}/end`, { method: "POST" });
      const data = await res.json();

      if (data.success) {
        toast.success("Meet ended successfully");
        setMeet((prev) =>
          prev ? { ...prev, status: "ended", endedAt: new Date().toISOString() } : null,
        );
      } else {
        throw new Error(data.message || "Failed to end meet");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to end meet");
    } finally {
      setIsEnding(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-md-surface flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-md-primary" />
      </div>
    );
  }

  if (error || !meet) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col items-center justify-center p-6">
        <p className="text-md-error mb-4">{error || "Meet not found"}</p>
        <button
          onClick={() => router.push("/dashboard")}
          className="text-md-primary hover:underline"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const status = statusConfig[meet.status];
  const StatusIcon = status.icon;
  const isWebinar = meet.type === "webinar";
  const isRegistered = isWebinar && meet.joinType === "registered";
  const registrationMethod = meet.registrationMethod ?? "google";
  const TypeIcon = isWebinar ? Radio : Video;
  const typeLabel = isWebinar ? "Webinar" : "Meet";

  const linkRows = [
    {
      key: "startUrl",
      label: "Host start link",
      hint: "Opens the room with host controls. Keep this private.",
      value: meet.startUrl,
      openable: true,
      refreshable: true,
    },
    {
      key: "joinUrl",
      label: "Participant join link",
      hint: isRegistered
        ? `${joinHint[registrationMethod]} People on your pre-approved list join straight away.`
        : "Anyone with this link can join by entering their name.",
      value: meet.joinUrl,
      openable: false,
      refreshable: false,
    },
  ];

  const timeline = [
    { label: "Created", value: meet.createdAt, done: true },
    { label: "Started", value: meet.startedAt, done: Boolean(meet.startedAt) },
    { label: "Ended", value: meet.endedAt, done: Boolean(meet.endedAt) },
  ];

  return (
    <div className="min-h-screen bg-md-surface">
      {/* Header — back + logo flush left, actions flush right */}
      <header className="sticky top-0 z-30 border-b border-md-outline-variant bg-md-surface/90 backdrop-blur">
        <div className="w-full px-3 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={() => router.push("/dashboard")}
              className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
              aria-label="Back to dashboard"
            >
              <ArrowLeft className="w-5 h-5 text-md-on-surface-variant" />
            </button>
            <Link href="/dashboard" className="flex items-center gap-2 sm:gap-3">
              <span className="text-lg sm:text-xl font-bold text-md-primary hidden sm:inline">
                SheryMeet
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {meet.status === "active" && (
              <button
                onClick={handleEndMeet}
                disabled={isEnding}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-sm font-medium bg-md-error-container text-md-on-error-container rounded-full hover:opacity-80 transition-opacity disabled:opacity-50"
              >
                {isEnding ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Square className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">End {typeLabel}</span>
              </button>
            )}
            {meet.status !== "ended" && (
              <a
                href={meet.startUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-sm font-medium bg-md-primary hover:bg-md-primary-hover text-md-on-primary rounded-full transition-colors"
              >
                <Play className="w-4 h-4" />
                {meet.status === "active" ? "Rejoin" : "Start"}
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {/* Summary banner */}
        <section className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4">
          <div
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center shrink-0 ${
              isWebinar ? "bg-md-tertiary" : "bg-md-primary"
            }`}
          >
            <TypeIcon
              className={`w-6 h-6 sm:w-7 sm:h-7 ${isWebinar ? "text-md-on-tertiary" : "text-md-on-primary"}`}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${status.color}`}
              >
                <StatusIcon className="w-3 h-3" />
                {status.label}
              </span>
              <span className="text-xs text-md-on-surface-variant">
                {typeLabel}
                {isWebinar &&
                  ` · ${
                    isRegistered
                      ? `Registration by ${registrationMethodLabel[registrationMethod]}`
                      : "Anonymous join"
                  }`}
              </span>
            </div>
            <button
              onClick={() => copyToClipboard(meet.meetCode, "meetCode")}
              className="group inline-flex items-center gap-2 max-w-full"
              title="Copy meet code"
            >
              <code className="font-mono text-xl sm:text-2xl font-semibold text-md-on-surface truncate">
                {meet.meetCode}
              </code>
              {copiedField === "meetCode" ? (
                <CheckCircle className="w-4 h-4 text-md-primary shrink-0" />
              ) : (
                <Copy className="w-4 h-4 text-md-on-surface-variant opacity-60 group-hover:opacity-100 shrink-0" />
              )}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:gap-6 text-left sm:text-right">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-md-on-surface-variant">
                Created
              </p>
              <p className="text-sm text-md-on-surface">{formatDateTime(meet.createdAt)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-md-on-surface-variant">
                Duration
              </p>
              <p className="text-sm text-md-on-surface">
                {formatDuration(meet.startedAt, meet.endedAt)}
              </p>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-3">
          {/* Links */}
          <div className="lg:col-span-2">
            <Card icon={Link2} title="Links">
              <div className="space-y-5">
                {linkRows.map((row) => (
                  <div key={row.key}>
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-xs font-semibold text-md-on-surface">{row.label}</p>
                      {row.refreshable && meet.status !== "ended" && (
                        <button
                          onClick={handleRefreshUrl}
                          disabled={isRefreshing}
                          className="inline-flex items-center gap-1.5 text-xs text-md-primary hover:text-md-primary-hover disabled:opacity-50"
                          title="Generate new token (use if link expired)"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                          />
                          {isRefreshing ? "Refreshing..." : "Refresh token"}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 rounded-xl bg-md-surface-container-low border border-md-outline-variant/50 pl-3 pr-1 py-1">
                      <input
                        type="text"
                        readOnly
                        value={row.value}
                        onFocus={(e) => e.currentTarget.select()}
                        className="flex-1 min-w-0 bg-transparent text-sm text-md-on-surface truncate focus:outline-none"
                      />
                      <button
                        onClick={() => copyToClipboard(row.value, row.key)}
                        className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors shrink-0"
                        title="Copy link"
                      >
                        {copiedField === row.key ? (
                          <CheckCircle className="w-4 h-4 text-md-primary" />
                        ) : (
                          <Copy className="w-4 h-4 text-md-on-surface-variant" />
                        )}
                      </button>
                      {row.openable && (
                        <a
                          href={row.value}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors shrink-0"
                          title="Open in new tab"
                        >
                          <ExternalLink className="w-4 h-4 text-md-on-surface-variant" />
                        </a>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-1.5">
                      <p className="text-xs text-md-on-surface-variant">{row.hint}</p>
                      {row.refreshable && lastRefreshed && (
                        <p className="text-xs text-md-on-surface-variant">
                          Token generated{" "}
                          {lastRefreshed.toLocaleTimeString(undefined, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <div className="mt-5">
              <Card icon={Film} title="Recordings">
                {isLoadingRecordings ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="w-5 h-5 animate-spin text-md-primary" />
                  </div>
                ) : recordings.length === 0 ? (
                  <p className="text-sm text-md-on-surface-variant">
                    No recordings for this session yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {recordings.map((rec) => {
                      const isReady = rec.recordingStatus === "completed" && rec.hasFile;
                      const isActing = actingEgressId === rec.egressId;
                      return (
                        <div
                          key={rec.egressId}
                          className="flex items-center justify-between gap-3 flex-wrap"
                        >
                          <div className="min-w-0">
                            <p className="text-sm text-md-on-surface">
                              {recordingStatusLabel[rec.recordingStatus]} ·{" "}
                              {formatSecondsDuration(rec.duration)}
                            </p>
                            <p className="text-xs text-md-on-surface-variant">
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
                            ) : rec.recordingStatus === "failed" ||
                              rec.recordingStatus === "aborted" ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-md-on-surface-variant">
                                <AlertCircle className="w-3.5 h-3.5" />
                                Unavailable
                              </span>
                            ) : (
                              <span className="text-xs text-md-on-surface-variant">
                                Processing...
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-5">
            <Card icon={CalendarClock} title="Timeline">
              <ol className="relative ml-1.5 border-l border-md-outline-variant">
                {timeline.map((step) => (
                  <li key={step.label} className="pl-4 pb-4 last:pb-0 relative">
                    <span
                      className={`absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full ${
                        step.done ? "bg-md-primary" : "bg-md-outline-variant"
                      }`}
                    />
                    <p className="text-xs text-md-on-surface-variant">{step.label}</p>
                    <p className="text-sm text-md-on-surface">{formatDateTime(step.value)}</p>
                  </li>
                ))}
              </ol>
            </Card>

            <Card icon={Settings2} title="Settings">
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-md-on-surface-variant">Type</dt>
                  <dd className="text-md-on-surface">{typeLabel}</dd>
                </div>
                {isWebinar && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-md-on-surface-variant">Join</dt>
                    <dd className="text-md-on-surface">
                      {isRegistered ? "Registration required" : "Anyone with the link"}
                    </dd>
                  </div>
                )}
                {isRegistered && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-md-on-surface-variant">Registration</dt>
                    <dd className="text-md-on-surface text-right">
                      {registrationMethodLabel[registrationMethod]}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-md-on-surface-variant shrink-0">Room ID</dt>
                  <dd className="text-md-on-surface font-mono text-xs truncate" title={meet.roomId}>
                    {meet.roomId}
                  </dd>
                </div>
              </dl>
              {isRegistered && meet.status !== "ended" && (
                <Link
                  href={`/dashboard/webinar/${meet.roomId}/registrations`}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-md-tertiary/20 text-md-tertiary rounded-full hover:bg-md-tertiary/30 transition-colors"
                >
                  <Users className="w-4 h-4" />
                  Manage registrations
                </Link>
              )}
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
