"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { LogOut, Coins } from "lucide-react";
import { Session } from "@/lib/auth";
import Sidebar, { DashboardTab, DASHBOARD_TAB_STORAGE_KEY } from "@/components/dashboard/Sidebar";
import MeetingsTab from "@/components/dashboard/tabs/MeetingsTab";
import WebinarsTab from "@/components/dashboard/tabs/WebinarsTab";
import ApiKeysTab from "@/components/dashboard/tabs/ApiKeysTab";
import RecordingsTab from "@/components/dashboard/tabs/RecordingsTab";

interface DashboardClientProps {
  session: Session | null;
}

// Custom sign in - redirect to Google OAuth
const signIn = () => {
  window.location.href = "/api/v1/auth/google";
};

// Custom sign out
const signOut = async () => {
  await fetch("/api/v1/auth/signout", { method: "POST" });
  window.location.href = "/dashboard";
};

function isDashboardTab(value: string | null): value is DashboardTab {
  return (
    value === "meetings" || value === "webinars" || value === "api-keys" || value === "recordings"
  );
}

export default function DashboardClient({ session }: DashboardClientProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>("meetings");

  // Restore the tab the user was on before navigating into a meet/webinar
  // details page, so coming "back" doesn't always reset to Meetings.
  useEffect(() => {
    const stored = sessionStorage.getItem(DASHBOARD_TAB_STORAGE_KEY);
    if (isDashboardTab(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveTab(stored);
    }
  }, []);

  const handleTabChange = (tab: DashboardTab) => {
    setActiveTab(tab);
    sessionStorage.setItem(DASHBOARD_TAB_STORAGE_KEY, tab);
  };

  // Not logged in - show login screen
  if (!session?.user) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col justify-center items-center p-6">
        <div className="text-center max-w-md">
          {/* Logo */}
          <div className="mb-8 flex items-center justify-center gap-3">
            <span className="text-4xl font-bold text-md-primary">SheryMeet</span>
          </div>

          <h1 className="text-4xl font-bold text-md-on-surface mb-4">Dashboard</h1>
          <p className="text-md-on-surface-variant mb-8">
            Sign in to create instant video meetings
          </p>

          <button
            onClick={signIn}
            className="inline-flex items-center justify-center gap-3 w-full max-w-xs mx-auto px-6 py-4 bg-md-surface-container border border-md-outline-variant rounded-xl hover:bg-md-surface-container-high transition-colors"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span className="text-md-on-surface font-medium">Sign in with Google</span>
          </button>
        </div>
      </div>
    );
  }

  // Logged in - show dashboard
  return (
    <div className="min-h-screen bg-md-surface">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-md-outline-variant bg-md-surface/90 backdrop-blur">
        <div className="w-full px-3 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="text-lg sm:text-xl font-bold text-md-primary">SheryMeet</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            {/* Wallet Balance */}
            <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-md-surface-container border border-md-outline-variant">
              <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-yellow-500" />
              <span className="text-xs sm:text-sm font-medium text-md-on-surface">
                {session.user.wallet?.coins ?? 0}
              </span>
            </div>

            {/* User Info */}
            <div className="flex items-center gap-2 sm:gap-3">
              {session.user.image && (
                <Image
                  src={session.user.image}
                  alt={session.user.name || "User"}
                  width={36}
                  height={36}
                  className="w-7 h-7 sm:w-9 sm:h-9 rounded-full"
                  unoptimized
                />
              )}
              <span className="text-sm text-md-on-surface-variant hidden md:inline">
                {session.user.name}
              </span>
            </div>

            <button
              onClick={signOut}
              className="p-1.5 sm:p-2 rounded-full hover:bg-md-surface-container-high transition-colors text-md-on-surface-variant"
              title="Sign out"
            >
              <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Sidebar + content */}
      <div className="flex flex-col sm:flex-row">
        <Sidebar active={activeTab} onChange={handleTabChange} />

        <main className="flex-1 min-w-0 px-4 sm:px-6 py-6 sm:py-8 max-w-5xl">
          {activeTab === "meetings" && <MeetingsTab session={session} />}
          {activeTab === "webinars" && <WebinarsTab session={session} />}
          {activeTab === "api-keys" && <ApiKeysTab />}
          {activeTab === "recordings" && <RecordingsTab />}
        </main>
      </div>
    </div>
  );
}
