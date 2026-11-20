"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  UserCheck,
  UserX,
  Clock,
  CheckCircle,
  XCircle,
  RefreshCw,
  ListChecks,
  Phone,
  Mail,
} from "lucide-react";
import { toast } from "sonner";
import AllowlistManager from "@/components/dashboard/AllowlistManager";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import { useDashboardSession } from "@/components/dashboard/DashboardSessionContext";
import {
  EmptyState,
  ListSkeleton,
  PageHeader,
  buttonStyles,
  copyText,
} from "@/components/dashboard/ui";

interface Registration {
  id: string;
  userId?: string;
  name: string;
  email?: string;
  phone?: string;
  status: "pending" | "approved" | "rejected";
  registeredAt: string;
  approvedAt?: string;
  rejectedAt?: string;
}

interface Stats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

type FilterStatus = "all" | "pending" | "approved" | "rejected";

interface WebinarInfo {
  roomId: string;
  roomCode: string;
  status: string;
  registrationMethod?: "google" | "phone" | "either";
}

export default function RegistrationsPage() {
  const params = useParams();
  const router = useRouter();
  const webinarId = params.webinarId as string;
  const session = useDashboardSession();

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [webinarInfo, setWebinarInfo] = useState<WebinarInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());

  // Pre-approved list window
  const [showAllowlist, setShowAllowlist] = useState(false);

  const fetchRegistrations = useCallback(async () => {
    try {
      const statusParam = filter !== "all" ? `?status=${filter}` : "";
      const res = await fetch(`/api/webinar/${webinarId}/registrations${statusParam}`, {
        credentials: "include",
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to fetch registrations");
      }

      setRegistrations(data.data.registrations);
      setStats(data.data.stats);
      if (data.data.webinar) {
        setWebinarInfo(data.data.webinar);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch registrations");
    } finally {
      setIsLoading(false);
    }
  }, [webinarId, filter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchRegistrations();
  }, [fetchRegistrations]);

  const handleApprove = async (registrationId: string) => {
    setProcessingIds((prev) => new Set(prev).add(registrationId));
    try {
      const res = await fetch(`/api/webinar/${webinarId}/registrations/${registrationId}/approve`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to approve");
      }

      toast.success("Registration approved");
      fetchRegistrations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to approve");
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(registrationId);
        return next;
      });
    }
  };

  const handleReject = async (registrationId: string) => {
    setProcessingIds((prev) => new Set(prev).add(registrationId));
    try {
      const res = await fetch(`/api/webinar/${webinarId}/registrations/${registrationId}/reject`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to reject");
      }

      toast.success("Registration rejected");
      fetchRegistrations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reject");
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(registrationId);
        return next;
      });
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString();
  };

  const getStatusBadge = (status: Registration["status"]) => {
    switch (status) {
      case "pending":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-md-primary/15 text-md-primary">
            <Clock className="w-3 h-3" />
            Pending
          </span>
        );
      case "approved":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-md-tertiary/15 text-md-tertiary">
            <CheckCircle className="w-3 h-3" />
            Approved
          </span>
        );
      case "rejected":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-md-error/15 text-md-error">
            <XCircle className="w-3 h-3" />
            Rejected
          </span>
        );
    }
  };

  const backButton = (
    <button
      onClick={() => router.push(`/dashboard/meets/${webinarId}`)}
      className={buttonStyles.icon}
      aria-label="Back to webinar"
    >
      <ArrowLeft className="w-5 h-5" />
    </button>
  );

  if (isLoading || error) {
    return (
      <div className="min-h-screen bg-md-surface">
        <DashboardHeader session={session} leading={backButton} />
        <main className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
          {isLoading ? (
            <ListSkeleton />
          ) : (
            <EmptyState
              icon={XCircle}
              title="We couldn't load registrations"
              description={error ?? ""}
              action={
                <button
                  onClick={() => router.push("/dashboard?tab=webinars")}
                  className={buttonStyles.secondary}
                >
                  Back to webinars
                </button>
              }
            />
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-md-surface">
      <DashboardHeader session={session} leading={backButton} />

      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        <PageHeader
          title="Registrations"
          description={`Approve or reject people who registered for this webinar${
            webinarInfo?.registrationMethod
              ? ` with ${
                  webinarInfo.registrationMethod === "google"
                    ? "Google"
                    : webinarInfo.registrationMethod === "phone"
                      ? "a phone OTP"
                      : "Google or a phone OTP"
                }`
              : ""
          }. People on your pre-approved list skip this step.`}
          actions={
            <>
              <button
                onClick={fetchRegistrations}
                className={buttonStyles.icon}
                aria-label="Refresh registrations"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button onClick={() => setShowAllowlist(true)} className={buttonStyles.secondary}>
                <ListChecks className="w-4 h-4" />
                Pre-approved list
              </button>
            </>
          }
        />

        {/* Filter chips double as the summary counts */}
        <div
          role="group"
          aria-label="Filter registrations"
          className="flex gap-1.5 mb-5 overflow-x-auto no-scrollbar"
        >
          {(["pending", "approved", "rejected", "all"] as FilterStatus[]).map((status) => {
            const selected = filter === status;
            const count = status === "all" ? stats.total : stats[status];
            return (
              <button
                key={status}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilter(status)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                  selected
                    ? "bg-md-on-surface text-md-surface border-md-on-surface"
                    : "border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container-high"
                }`}
              >
                {status.charAt(0).toUpperCase() + status.slice(1)}
                <span
                  className={`text-xs tabular-nums ${
                    status === "pending" && count > 0 && !selected
                      ? "px-1.5 rounded-full bg-md-primary text-md-on-primary"
                      : selected
                        ? "opacity-70"
                        : ""
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Registrations List */}
        <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl overflow-hidden">
          {registrations.length === 0 ? (
            <div className="p-10 flex flex-col items-center gap-4 text-center text-sm text-md-on-surface-variant">
              {filter === "pending"
                ? "Nothing waiting for review. New registrations will show up here."
                : filter === "all"
                  ? "No one has registered yet. Share the join link to start collecting registrations."
                  : `No ${filter} registrations.`}
              {stats.total === 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyText(`${window.location.origin}/meet/${webinarId}`);
                    if (ok) toast.success("Join link copied");
                    else toast.error("Couldn't copy the link");
                  }}
                  className={buttonStyles.secondary}
                >
                  Copy join link
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-md-outline-variant">
              {registrations.map((reg) => (
                <div key={reg.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-md-on-surface truncate">{reg.name}</span>
                      {getStatusBadge(reg.status)}
                    </div>
                    <div className="flex flex-wrap gap-3 text-sm text-md-on-surface-variant">
                      {reg.email && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          {reg.email}
                        </span>
                      )}
                      {reg.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          +91 {reg.phone}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-md-on-surface-variant mt-1">
                      Registered: {formatDate(reg.registeredAt)}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-2 shrink-0">
                    {reg.status === "pending" && (
                      <>
                        <button
                          onClick={() => handleApprove(reg.id)}
                          disabled={processingIds.has(reg.id)}
                          className={buttonStyles.primary}
                        >
                          {processingIds.has(reg.id) ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                          Approve
                        </button>
                        <button
                          onClick={() => handleReject(reg.id)}
                          disabled={processingIds.has(reg.id)}
                          className={buttonStyles.dangerSoft}
                        >
                          {processingIds.has(reg.id) ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <UserX className="w-4 h-4" />
                          )}
                          Reject
                        </button>
                      </>
                    )}
                    {reg.status === "approved" && (
                      <button
                        onClick={() => handleReject(reg.id)}
                        disabled={processingIds.has(reg.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-md-surface-container-high hover:bg-md-surface-container border border-md-outline-variant text-md-on-surface rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {processingIds.has(reg.id) ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <UserX className="w-4 h-4" />
                        )}
                        Revoke
                      </button>
                    )}
                    {reg.status === "rejected" && (
                      <button
                        onClick={() => handleApprove(reg.id)}
                        disabled={processingIds.has(reg.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-md-surface-container-high hover:bg-md-surface-container border border-md-outline-variant text-md-on-surface rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {processingIds.has(reg.id) ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                        Approve
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showAllowlist && (
        <AllowlistManager
          webinarId={webinarId}
          registrationMethod={webinarInfo?.registrationMethod}
          readOnly={webinarInfo?.status === "ended"}
          onClose={() => setShowAllowlist(false)}
        />
      )}
    </div>
  );
}
