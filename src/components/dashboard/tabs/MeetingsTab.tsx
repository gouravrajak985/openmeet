"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Video } from "lucide-react";
import { toast } from "sonner";
import { Session } from "@/lib/auth";
import SessionList, { MeetHistoryItem } from "@/components/dashboard/SessionList";
import { Notice, PageHeader, buttonStyles } from "@/components/dashboard/ui";

interface MeetingsTabProps {
  session: Session;
}

export default function MeetingsTab({ session }: MeetingsTabProps) {
  const router = useRouter();
  const [meets, setMeets] = useState<MeetHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  const fetchMeets = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard/meets?type=meet");
      const data = await response.json();
      if (data.success && data.data?.meets) {
        setMeets(data.data.meets);
      }
    } catch (error) {
      console.error("Failed to fetch meetings:", error);
      toast.error("Couldn't load your meetings. Refresh the page to try again.");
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
        throw new Error(data.error || data.message || "Couldn't create the meeting");
      }
      router.push(`/dashboard/meets/${data.data.roomId}`);
      // Re-read the session so the header shows the coin that was just spent.
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create the meeting");
      setIsCreating(false);
    }
  };

  const handleEndMeet = async (meetCode: string) => {
    try {
      const response = await fetch(`/api/dashboard/meets/${meetCode}/end`, { method: "POST" });
      const data = await response.json();
      if (!data.success) throw new Error(data.message || "Couldn't end the meeting");
      toast.success("Meeting ended");
      void fetchMeets();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't end the meeting");
      throw error;
    }
  };

  const noCoins = (session.user.wallet?.coins ?? 0) < 1;

  const createButton = (
    <button
      onClick={handleCreate}
      disabled={isCreating || noCoins}
      className={buttonStyles.primary}
    >
      {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
      New meeting
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Meetings"
        description="Instant rooms where everyone can talk and share video. Create one, then share the join link."
        actions={isLoading || meets.length > 0 ? createButton : undefined}
      />

      {noCoins && (
        <Notice>You need at least 1 coin to create a meeting. Contact support to add coins.</Notice>
      )}

      <SessionList
        sessions={meets}
        isLoading={isLoading}
        noun="meeting"
        emptyIcon={Video}
        emptyDescription="Create a meeting to get a host link for you and a join link for everyone else."
        emptyAction={noCoins ? undefined : createButton}
        onEnd={handleEndMeet}
      />
    </div>
  );
}
