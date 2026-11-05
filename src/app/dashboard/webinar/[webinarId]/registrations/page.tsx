"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  UserCheck,
  UserX,
  Clock,
  Users,
  CheckCircle,
  XCircle,
  RefreshCw,
  Upload,
  Phone,
  Mail,
  X,
} from "lucide-react";
import { toast } from "sonner";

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

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [webinarInfo, setWebinarInfo] = useState<WebinarInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());

  // Allowlist state
  const [showAllowlistModal, setShowAllowlistModal] = useState(false);
  const [allowlistType, setAllowlistType] = useState<"email" | "phone">("email");
  const [allowlistText, setAllowlistText] = useState("");
  const [isImportingAllowlist, setIsImportingAllowlist] = useState(false);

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

  const handleImportAllowlist = async () => {
    const lines = allowlistText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (lines.length === 0) {
      toast.error("Please enter at least one email or phone number");
      return;
    }
    setIsImportingAllowlist(true);
    try {
      const res = await fetch(`/api/webinar/${webinarId}/allowlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type: allowlistType, values: lines }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || "Failed to import");
      }
      toast.success(`Added ${data.data.added} to allowlist`);
      setShowAllowlistModal(false);
      setAllowlistText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to import allowlist");
    } finally {
      setIsImportingAllowlist(false);
    }
  };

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
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-400">
            <Clock className="w-3 h-3" />
            Pending
          </span>
        );
      case "approved":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-500/20 text-green-400">
            <CheckCircle className="w-3 h-3" />
            Approved
          </span>
        );
      case "rejected":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-red-500/20 text-red-400">
            <XCircle className="w-3 h-3" />
            Rejected
          </span>
        );
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-md-surface flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-md-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col items-center justify-center p-6">
        <p className="text-md-error mb-4">{error}</p>
        <button
          onClick={() => router.push("/dashboard")}
          className="text-md-primary hover:underline"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-md-surface">
      {/* Header */}
      <header className="border-b border-md-outline-variant">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center gap-4">
          <button
            onClick={() => router.push("/dashboard")}
            className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-md-on-surface-variant" />
          </button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-md-tertiary">
              <Users className="w-5 h-5 text-md-on-tertiary" />
            </div>
            <div>
              <span className="text-xl font-bold text-md-on-surface">Webinar Registrations</span>
              <p className="text-sm text-md-on-surface-variant">
                Manage participant access
                {webinarInfo?.registrationMethod && (
                  <span className="ml-2 px-2 py-0.5 bg-md-surface-container-high rounded text-xs">
                    {webinarInfo.registrationMethod === "google" && "Google only"}
                    {webinarInfo.registrationMethod === "phone" && "Phone only"}
                    {webinarInfo.registrationMethod === "either" && "Google or Phone"}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setShowAllowlistModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-md-surface-container hover:bg-md-surface-container-high border border-md-outline-variant rounded-lg text-sm font-medium text-md-on-surface transition-colors"
              title="Import pre-approved list"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Import Allowlist</span>
            </button>
            <button
              onClick={fetchRegistrations}
              className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
              title="Refresh"
            >
              <RefreshCw className="w-5 h-5 text-md-on-surface-variant" />
            </button>
          </div>
        </div>
      </header>

      {/* Stats Cards */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-xl p-4">
            <div className="text-2xl font-bold text-md-on-surface">{stats.total}</div>
            <div className="text-sm text-md-on-surface-variant">Total</div>
          </div>
          <div className="bg-md-surface-container border border-md-outline-variant rounded-xl p-4">
            <div className="text-2xl font-bold text-yellow-400">{stats.pending}</div>
            <div className="text-sm text-md-on-surface-variant">Pending</div>
          </div>
          <div className="bg-md-surface-container border border-md-outline-variant rounded-xl p-4">
            <div className="text-2xl font-bold text-green-400">{stats.approved}</div>
            <div className="text-sm text-md-on-surface-variant">Approved</div>
          </div>
          <div className="bg-md-surface-container border border-md-outline-variant rounded-xl p-4">
            <div className="text-2xl font-bold text-red-400">{stats.rejected}</div>
            <div className="text-sm text-md-on-surface-variant">Rejected</div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-2">
          {(["all", "pending", "approved", "rejected"] as FilterStatus[]).map((status) => (
            <button
              key={status}
              onClick={() => setFilter(status)}
              className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
                filter === status
                  ? "bg-md-primary text-md-on-primary"
                  : "bg-md-surface-container border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high"
              }`}
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
              {status === "all" && ` (${stats.total})`}
              {status === "pending" && ` (${stats.pending})`}
              {status === "approved" && ` (${stats.approved})`}
              {status === "rejected" && ` (${stats.rejected})`}
            </button>
          ))}
        </div>

        {/* Registrations List */}
        <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl overflow-hidden">
          {registrations.length === 0 ? (
            <div className="p-8 text-center text-md-on-surface-variant">No registrations found</div>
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
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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

      {/* Allowlist Import Modal */}
      {showAllowlistModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl w-full max-w-lg">
            <div className="flex items-center justify-between p-4 border-b border-md-outline-variant">
              <h2 className="text-lg font-semibold text-md-on-surface">Import Pre-Approved List</h2>
              <button
                onClick={() => setShowAllowlistModal(false)}
                className="p-1 hover:bg-md-surface-container-high rounded-lg"
              >
                <X className="w-5 h-5 text-md-on-surface-variant" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-sm text-md-on-surface-variant">
                Add emails or phone numbers that will be automatically approved when they register.
              </p>

              <div className="flex gap-2">
                <button
                  onClick={() => setAllowlistType("email")}
                  className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    allowlistType === "email"
                      ? "bg-md-primary text-md-on-primary"
                      : "bg-md-surface-container-high text-md-on-surface border border-md-outline-variant"
                  }`}
                >
                  <Mail className="w-4 h-4 inline mr-1.5" />
                  Emails
                </button>
                <button
                  onClick={() => setAllowlistType("phone")}
                  className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    allowlistType === "phone"
                      ? "bg-md-primary text-md-on-primary"
                      : "bg-md-surface-container-high text-md-on-surface border border-md-outline-variant"
                  }`}
                >
                  <Phone className="w-4 h-4 inline mr-1.5" />
                  Phone Numbers
                </button>
              </div>

              <div>
                <label className="text-sm text-md-on-surface-variant mb-1 block">
                  {allowlistType === "email"
                    ? "Paste emails (one per line or comma-separated)"
                    : "Paste phone numbers (10 digits, one per line or comma-separated)"}
                </label>
                <textarea
                  value={allowlistText}
                  onChange={(e) => setAllowlistText(e.target.value)}
                  placeholder={
                    allowlistType === "email"
                      ? "user1@example.com\nuser2@example.com"
                      : "9876543210\n9123456789"
                  }
                  rows={6}
                  className="w-full px-4 py-3 bg-md-surface border border-md-outline-variant rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/50 focus:outline-none focus:border-md-primary resize-none font-mono text-sm"
                />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowAllowlistModal(false)}
                  className="flex-1 px-4 py-3 border border-md-outline-variant rounded-full text-md-on-surface font-medium hover:bg-md-surface-container-high transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleImportAllowlist}
                  disabled={isImportingAllowlist || !allowlistText.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 bg-md-primary text-md-on-primary rounded-full font-medium hover:opacity-90 transition-colors disabled:opacity-50"
                >
                  {isImportingAllowlist && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isImportingAllowlist ? "Importing..." : "Import"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
