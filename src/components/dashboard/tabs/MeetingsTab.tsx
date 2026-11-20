"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Session } from "@/lib/auth";
import SessionList, { MeetHistoryItem } from "@/components/dashboard/SessionList";

interface MeetingsTabProps {
  session: Session;
}

export default function MeetingsTab({ session }: MeetingsTabProps) {
  const router = useRouter();
  const [meets, setMeets] = useState<MeetHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [endingMeetId, setEndingMeetId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const fetchMeets = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/dashboard/meets?type=meet");
      const data = await response.json();
      if (data.success && data.data?.meets) {
        setMeets(data.data.meets);
      }
    } catch (error) {
      console.error("Failed to fetch meetings:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchMeets();
  }, [fetchMeets]);

  const handleCreate = async () => {
    setIsCreating(true);
    try {
      const response = await fetch("/api/dashboard/meets/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "meet" }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to create meeting");
      }
      router.push(`/dashboard/meets/${data.data.roomId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create meeting");
      setIsCreating(false);
    }
  };

  const handleEndMeet = async (meetCode: string) => {
    setEndingMeetId(meetCode);
    try {
      const response = await fetch(`/api/dashboard/meets/${meetCode}/end`, { method: "POST" });
      const data = await response.json();
      if (data.success) {
        toast.success("Meeting ended successfully");
        fetchMeets();
      } else {
        throw new Error(data.message || "Failed to end meeting");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to end meeting");
    } finally {
      setEndingMeetId(null);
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

  const noCoins = (session.user.wallet?.coins ?? 0) < 1;

  return (
    <div>
      <div className="flex items-center justify-between mb-4 sm:mb-6 gap-3 flex-wrap">
        <h2 className="text-lg sm:text-xl font-bold text-md-on-surface">
          Meetings
          {meets.length > 0 && (
            <span className="ml-2 text-sm font-medium text-md-on-surface-variant">
              {meets.length}
            </span>
          )}
        </h2>
        <button
          onClick={handleCreate}
          disabled={isCreating || noCoins}
          className="inline-flex items-center gap-2 px-4 py-2 bg-md-primary hover:bg-md-primary-hover text-md-on-primary rounded-full text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title={noCoins ? "You need at least 1 coin to create a meeting" : undefined}
        >
          {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          New Meeting
        </button>
      </div>

      {noCoins && (
        <p className="text-md-error text-sm mb-4">
          You need at least 1 coin to create a meeting. Contact support to add coins.
        </p>
      )}

      <SessionList
        sessions={meets}
        isLoading={isLoading}
        emptyMessage="No meetings yet. Create one to get a link to share."
        endingMeetId={endingMeetId}
        onEnd={handleEndMeet}
        copiedField={copiedField}
        onCopy={copyToClipboard}
      />
    </div>
  );
}
