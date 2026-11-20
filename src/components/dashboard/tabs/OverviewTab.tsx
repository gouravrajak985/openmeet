"use client";

import { useCallback, useEffect, useState } from "react";
import { Video, Radio } from "lucide-react";
import { PageHeader, ListSkeleton } from "@/components/dashboard/ui";

interface OverviewCounts {
  liveMeetings: number;
  totalMeetings: number;
  liveWebinars: number;
  totalWebinars: number;
}

function StatCard({
  icon: Icon,
  label,
  value,
  live,
}: {
  icon: typeof Video;
  label: string;
  value: number;
  live?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container p-5">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-9 h-9 rounded-xl bg-md-surface-container-high flex items-center justify-center">
          <Icon className="w-4 h-4 text-md-on-surface-variant" />
        </div>
        {live && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-md-tertiary/15 text-md-tertiary">
            <span className="w-1.5 h-1.5 rounded-full bg-md-tertiary animate-pulse" />
            Live
          </span>
        )}
      </div>
      <p className="text-3xl font-semibold text-md-on-surface tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-md-on-surface-variant">{label}</p>
    </div>
  );
}

export default function OverviewTab() {
  const [counts, setCounts] = useState<OverviewCounts | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/admin/overview");
      const data = await res.json();
      if (data.success && data.data) {
        setCounts(data.data);
      }
    } catch (error) {
      console.error("Failed to fetch overview:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchOverview();
  }, [fetchOverview]);

  return (
    <div>
      <PageHeader title="Overview" description="Live and total counts across every user." />

      {isLoading || !counts ? (
        <ListSkeleton rows={1} />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <StatCard icon={Video} label="Live meetings" value={counts.liveMeetings} live />
          <StatCard icon={Video} label="Total meetings" value={counts.totalMeetings} />
          <StatCard icon={Radio} label="Live webinars" value={counts.liveWebinars} live />
          <StatCard icon={Radio} label="Total webinars" value={counts.totalWebinars} />
        </div>
      )}
    </div>
  );
}
