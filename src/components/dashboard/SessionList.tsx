"use client";

import { useRouter } from "next/navigation";
import { Copy, CheckCircle, Loader2, Square, Clock, Play, Radio, Video, Users } from "lucide-react";
import { sessionLabel, formatRelativeTime } from "@/lib/dashboard-format";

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
}

const statusConfig = {
  scheduled: { label: "Scheduled", color: "bg-yellow-500/20 text-yellow-400", icon: Clock },
  active: { label: "Active", color: "bg-green-500/20 text-green-400", icon: Play },
  ended: {
    label: "Ended",
    color: "bg-md-outline-variant/30 text-md-on-surface-variant",
    icon: Square,
  },
};

interface SessionListProps {
  sessions: MeetHistoryItem[];
  isLoading: boolean;
  emptyMessage: string;
  endingMeetId: string | null;
  onEnd: (meetCode: string) => void;
  copiedField: string | null;
  onCopy: (text: string, field: string) => void;
}

export default function SessionList({
  sessions,
  isLoading,
  emptyMessage,
  endingMeetId,
  onEnd,
  copiedField,
  onCopy,
}: SessionListProps) {
  const router = useRouter();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-md-primary" />
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="text-center py-8 text-sm sm:text-base text-md-on-surface-variant">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-2 sm:space-y-3">
      {sessions.map((meet) => {
        const StatusIcon = statusConfig[meet.status].icon;
        const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
        const joinUrl = `${baseUrl}/meet/${meet.roomId}`;
        const isWebinar = meet.type === "webinar";

        return (
          <div
            key={meet.roomId}
            onClick={() => router.push(`/dashboard/meets/${meet.roomId}`)}
            className="bg-md-surface-container border border-md-outline-variant rounded-xl p-3 sm:p-4 cursor-pointer hover:bg-md-surface-container-high transition-colors"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
              <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-wrap">
                <div
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium shrink-0 ${isWebinar ? "bg-md-tertiary/20 text-md-tertiary" : "bg-md-primary/20 text-md-primary"}`}
                >
                  {isWebinar ? <Radio className="w-3 h-3" /> : <Video className="w-3 h-3" />}
                  <span>{sessionLabel(meet.type, meet.joinType, meet.registrationMethod)}</span>
                </div>

                <div
                  className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${statusConfig[meet.status].color}`}
                >
                  <StatusIcon className="w-3 h-3" />
                  <span>{statusConfig[meet.status].label}</span>
                </div>

                <code className="font-mono text-xs sm:text-sm text-md-on-surface truncate max-w-[120px] sm:max-w-none">
                  {meet.meetCode}
                </code>

                <span className="text-xs hidden md:inline text-md-on-surface-variant">
                  {formatRelativeTime(meet.createdAt)}
                </span>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(joinUrl, `join-${meet.roomId}`);
                  }}
                  className="p-1.5 sm:p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
                  title="Copy join URL"
                >
                  {copiedField === `join-${meet.roomId}` ? (
                    <CheckCircle className="w-4 h-4 text-md-primary" />
                  ) : (
                    <Copy className="w-4 h-4 text-md-on-surface-variant" />
                  )}
                </button>

                {isWebinar && meet.joinType === "registered" && meet.status !== "ended" && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      router.push(`/dashboard/webinar/${meet.roomId}/registrations`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs font-medium bg-md-tertiary/20 text-md-tertiary rounded-lg hover:bg-md-tertiary/30 transition-colors"
                  >
                    <Users className="w-3 h-3" />
                    <span className="hidden sm:inline">Manage</span>
                  </button>
                )}

                {meet.status === "active" && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onEnd(meet.meetCode);
                    }}
                    disabled={endingMeetId === meet.meetCode}
                    className="px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs font-medium bg-md-error-container text-md-on-error-container rounded-lg hover:opacity-80 transition-opacity disabled:opacity-50"
                  >
                    {endingMeetId === meet.meetCode ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      "End"
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
