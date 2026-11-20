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
import { formatDateTime, formatDuration, formatSecondsDuration } from "@/lib/dashboard-format";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import { useDashboardSession } from "@/components/dashboard/DashboardSessionContext";
import { ConfirmDialog, EmptyState, StatusBadge, buttonStyles } from "@/components/dashboard/ui";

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
  /** Set only when an admin is viewing a session they didn't create. */
  creator: { name: string; email: string } | null;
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
  const session = useDashboardSession();
  const [confirmEnd, setConfirmEnd] = useState(false);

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
        toast.success(`${meet?.type === "webinar" ? "Webinar" : "Meeting"} ended`);
        setConfirmEnd(false);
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

  if (isLoading || error || !meet) {
    return (
      <div className="min-h-screen bg-md-surface">
        <DashboardHeader
          session={session}
          leading={
            <button
              onClick={() => router.push("/dashboard")}
              className={buttonStyles.icon}
              aria-label="Back to dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          }
        />
        <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
          {isLoading ? (
            <div className="space-y-5" aria-busy="true" aria-label="Loading">
              <div className="h-5 w-40 rounded-full bg-md-surface-container-high animate-pulse" />
              <div className="h-10 w-72 rounded-lg bg-md-surface-container-high animate-pulse" />
              <div className="grid gap-5 lg:grid-cols-3">
                <div className="lg:col-span-2 h-56 rounded-2xl bg-md-surface-container animate-pulse" />
                <div className="h-56 rounded-2xl bg-md-surface-container animate-pulse" />
              </div>
            </div>
          ) : (
            <EmptyState
              icon={AlertCircle}
              title="We couldn't open this session"
              description={`${error || "Session not found"}. It may have been removed, or the link may be wrong.`}
              action={
                <Link href="/dashboard" className={buttonStyles.secondary}>
                  Back to dashboard
                </Link>
              }
            />
          )}
        </main>
      </div>
    );
  }

  const isWebinar = meet.type === "webinar";
  const isRegistered = isWebinar && meet.joinType === "registered";
  const registrationMethod = meet.registrationMethod ?? "google";
  const TypeIcon = isWebinar ? Radio : Video;
  const typeLabel = isWebinar ? "Webinar" : "Meeting";
  const backHref = `/dashboard?tab=${isWebinar ? "webinars" : "meetings"}`;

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
  const durationText = meet.startedAt ? formatDuration(meet.startedAt, meet.endedAt) : null;

  return (
    <div className="min-h-screen bg-md-surface">
      <DashboardHeader
        session={session}
        leading={
          <button
            onClick={() => router.push(backHref)}
            className={buttonStyles.icon}
            aria-label={`Back to ${isWebinar ? "webinars" : "meetings"}`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        }
      />

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-5">
        {/* Title row: what this is, its state, and the main actions */}
        <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-5 pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <StatusBadge status={meet.status} />
              <span className="inline-flex items-center gap-1.5 text-sm text-md-on-surface-variant">
                <TypeIcon className="w-4 h-4" />
                {typeLabel}
                {isWebinar &&
                  ` · ${
                    isRegistered
                      ? `Approval required, ${registrationMethodLabel[registrationMethod]}`
                      : "Open to anyone with the link"
                  }`}
              </span>
              {meet.creator && (
                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-md-surface-container-high text-md-on-surface-variant">
                  Created by {meet.creator.name}
                </span>
              )}
            </div>
            <button
              onClick={() => copyToClipboard(meet.meetCode, "meetCode")}
              className="group inline-flex items-center gap-3 max-w-full rounded-lg"
              title="Copy code"
            >
              <span className="font-mono text-xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-md-on-surface break-all text-left">
                {meet.meetCode}
              </span>
              {copiedField === "meetCode" ? (
                <CheckCircle className="w-5 h-5 text-md-primary shrink-0" />
              ) : (
                <Copy className="w-5 h-5 text-md-on-surface-variant opacity-50 group-hover:opacity-100 shrink-0" />
              )}
              <span className="sr-only">Copy code</span>
            </button>
          </div>

          {meet.status !== "ended" && (
            <div className="flex items-center gap-2 shrink-0">
              {meet.status === "active" && (
                <button
                  onClick={() => setConfirmEnd(true)}
                  disabled={isEnding}
                  className={buttonStyles.dangerSoft}
                >
                  <Square className="w-4 h-4" />
                  End {typeLabel.toLowerCase()}
                </button>
              )}
              <a
                href={meet.startUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${buttonStyles.primary} px-5 py-2.5`}
              >
                <Play className="w-4 h-4" />
                {meet.status === "active" ? "Rejoin as host" : `Start ${typeLabel.toLowerCase()}`}
              </a>
            </div>
          )}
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
                    <p
                      className={`text-sm ${step.done ? "text-md-on-surface" : "text-md-on-surface-variant"}`}
                    >
                      {step.done ? formatDateTime(step.value) : "Not yet"}
                    </p>
                  </li>
                ))}
              </ol>
              {durationText && (
                <p className="mt-4 pt-4 border-t border-md-outline-variant text-sm text-md-on-surface-variant">
                  {meet.status === "active" ? "Running for" : "Ran for"}{" "}
                  <span className="text-md-on-surface font-medium">{durationText}</span>
                </p>
              )}
            </Card>

            {(isWebinar || meet.roomId !== meet.meetCode) && (
              <Card icon={Settings2} title="Details">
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
                  {meet.roomId !== meet.meetCode && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-md-on-surface-variant shrink-0">Room ID</dt>
                      <dd
                        className="text-md-on-surface font-mono text-xs truncate"
                        title={meet.roomId}
                      >
                        {meet.roomId}
                      </dd>
                    </div>
                  )}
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
            )}
          </div>
        </div>
      </main>

      <ConfirmDialog
        open={confirmEnd}
        title={`End this ${typeLabel.toLowerCase()}?`}
        description="Everyone in the room will be disconnected right away. This can't be undone."
        confirmLabel={`End ${typeLabel.toLowerCase()}`}
        isPending={isEnding}
        onConfirm={handleEndMeet}
        onCancel={() => setConfirmEnd(false)}
      />
    </div>
  );
}
