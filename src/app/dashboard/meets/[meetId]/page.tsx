"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Video, ArrowLeft, Copy, CheckCircle, Loader2, Square, Clock, Play, ExternalLink, Radio } from "lucide-react";
import { toast } from "sonner";

interface MeetDetails {
  meetCode: string;
  roomId: string;
  type: "meet" | "webinar";
  joinType?: "anonymous" | "registered" | null;
  status: "scheduled" | "active" | "ended";
  startUrl: string;
  joinUrl: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

const statusConfig = {
  scheduled: { label: "Scheduled", color: "bg-yellow-500/20 text-yellow-400", icon: Clock },
  active: { label: "Active", color: "bg-green-500/20 text-green-400", icon: Play },
  ended: { label: "Ended", color: "bg-md-outline-variant/30 text-md-on-surface-variant", icon: Square },
};

function formatDateTime(dateString: string | null): string {
  if (!dateString) return "—";
  return new Date(dateString).toLocaleString();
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

  useEffect(() => {
    async function fetchMeet() {
      try {
        const res = await fetch(`/api/dashboard/meets/${meetId}`);
        const data = await res.json();

        if (!res.ok || !data.success) {
          throw new Error(data.message || "Failed to fetch meet");
        }

        setMeet(data.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch meet");
      } finally {
        setIsLoading(false);
      }
    }

    fetchMeet();
  }, [meetId]);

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
        setMeet((prev) => prev ? { ...prev, status: "ended" } : null);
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

  const StatusIcon = statusConfig[meet.status].icon;
  const isWebinar = meet.type === "webinar";
  const TypeIcon = isWebinar ? Radio : Video;

  return (
    <div className="min-h-screen bg-md-surface">
      {/* Header */}
      <header className="border-b border-md-outline-variant">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center gap-4">
          <button
            onClick={() => router.push("/dashboard")}
            className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-md-on-surface-variant" />
          </button>
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isWebinar ? "bg-md-tertiary" : "bg-md-primary"}`}>
              <TypeIcon className={`w-5 h-5 ${isWebinar ? "text-md-on-tertiary" : "text-md-on-primary"}`} />
            </div>
            <span className="text-xl font-bold text-md-on-surface">{isWebinar ? "Webinar" : "Meet"} Details</span>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-4xl mx-auto px-6 py-10">
        <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6">
          {/* Type, Status & Code */}
          <div className="flex items-center gap-4 mb-6 flex-wrap">
            {/* Type Badge */}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-medium ${isWebinar ? "bg-md-tertiary/20 text-md-tertiary" : "bg-md-primary/20 text-md-primary"}`}>
              <TypeIcon className="w-4 h-4" />
              {isWebinar ? "Webinar" : "Meet"}
              {meet.joinType && <span className="opacity-70">({meet.joinType})</span>}
            </div>
            {/* Status Badge */}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium ${statusConfig[meet.status].color}`}>
              <StatusIcon className="w-4 h-4" />
              {statusConfig[meet.status].label}
            </div>
            <code className="font-mono text-lg text-md-on-surface">{meet.meetCode}</code>
          </div>

          {/* URLs */}
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Start URL (Host)
              </label>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  readOnly
                  value={meet.startUrl}
                  className="flex-1 px-3 py-2 bg-md-surface-container-low rounded-lg text-md-on-surface text-sm"
                />
                <button
                  onClick={() => copyToClipboard(meet.startUrl, "startUrl")}
                  className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
                >
                  {copiedField === "startUrl" ? (
                    <CheckCircle className="w-4 h-4 text-md-primary" />
                  ) : (
                    <Copy className="w-4 h-4 text-md-on-surface-variant" />
                  )}
                </button>
                <a
                  href={meet.startUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
                >
                  <ExternalLink className="w-4 h-4 text-md-on-surface-variant" />
                </a>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Join URL (Participants)
              </label>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  readOnly
                  value={meet.joinUrl}
                  className="flex-1 px-3 py-2 bg-md-surface-container-low rounded-lg text-md-on-surface text-sm"
                />
                <button
                  onClick={() => copyToClipboard(meet.joinUrl, "joinUrl")}
                  className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
                >
                  {copiedField === "joinUrl" ? (
                    <CheckCircle className="w-4 h-4 text-md-primary" />
                  ) : (
                    <Copy className="w-4 h-4 text-md-on-surface-variant" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Timestamps */}
          <div className="grid grid-cols-3 gap-4 mt-6 pt-6 border-t border-md-outline-variant">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Created
              </label>
              <p className="text-sm text-md-on-surface mt-1">{formatDateTime(meet.createdAt)}</p>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Started
              </label>
              <p className="text-sm text-md-on-surface mt-1">{formatDateTime(meet.startedAt)}</p>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Ended
              </label>
              <p className="text-sm text-md-on-surface mt-1">{formatDateTime(meet.endedAt)}</p>
            </div>
          </div>

          {/* Actions */}
          {meet.status === "active" && (
            <div className="mt-6 pt-6 border-t border-md-outline-variant">
              <button
                onClick={handleEndMeet}
                disabled={isEnding}
                className="px-4 py-2 bg-md-error-container text-md-on-error-container rounded-lg hover:opacity-80 transition-opacity disabled:opacity-50"
              >
                {isEnding ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "End Meeting"
                )}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
