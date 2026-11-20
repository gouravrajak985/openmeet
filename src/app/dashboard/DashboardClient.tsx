"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Video, Radio, Film, KeyRound } from "lucide-react";
import { Session } from "@/lib/auth";
import Sidebar, {
  ADMIN_ONLY_TABS,
  DashboardTab,
  DASHBOARD_TAB_STORAGE_KEY,
  isDashboardTab,
} from "@/components/dashboard/Sidebar";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import MeetingsTab from "@/components/dashboard/tabs/MeetingsTab";
import WebinarsTab from "@/components/dashboard/tabs/WebinarsTab";
import ApiKeysTab from "@/components/dashboard/tabs/ApiKeysTab";
import RecordingsTab from "@/components/dashboard/tabs/RecordingsTab";
import OverviewTab from "@/components/dashboard/tabs/OverviewTab";
import UsersTab from "@/components/dashboard/tabs/UsersTab";

interface DashboardClientProps {
  session: Session | null;
}

const signIn = () => {
  window.location.href = "/api/v1/auth/google";
};

const FEATURES = [
  { icon: Video, text: "Start a meeting and share one link" },
  { icon: Radio, text: "Run webinars with open or approval-only entry" },
  { icon: Film, text: "Watch and download your recordings" },
  { icon: KeyRound, text: "Embed meetings in your product with API keys" },
];

function SignInScreen() {
  return (
    <div className="min-h-screen bg-md-surface flex flex-col">
      <div className="px-5 sm:px-8 py-5 flex items-center gap-2">
        <span className="text-xl font-bold text-md-primary">SheryMeet</span>
      </div>

      <main className="flex-1 flex items-center justify-center px-5 sm:px-8 pb-16">
        <div className="w-full max-w-4xl grid gap-10 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold leading-tight text-md-on-surface">
              Your meetings, webinars and recordings in one place
            </h1>
            <ul className="mt-8 space-y-3">
              {FEATURES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-md-on-surface-variant">
                  <span className="w-8 h-8 rounded-lg bg-md-surface-container-high flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-md-primary" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-3xl border border-md-outline-variant bg-md-surface-container p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-md-on-surface">Sign in to your dashboard</h2>
            <p className="mt-1.5 text-sm text-md-on-surface-variant">
              Use your Google account. New accounts are created automatically.
            </p>
            <button
              onClick={signIn}
              className="mt-6 w-full inline-flex items-center justify-center gap-3 px-6 py-3.5 bg-md-on-surface text-md-surface rounded-full font-medium hover:opacity-90 transition-opacity"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden>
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
              Continue with Google
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function DashboardClient({ session }: DashboardClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const [storedTab, setStoredTab] = useState<DashboardTab | null>(null);

  // With no ?tab= in the URL, fall back to the tab used last in this browser
  // tab, so coming back from a detail page doesn't always reset to Meetings.
  useEffect(() => {
    if (tabParam) return;
    const stored = sessionStorage.getItem(DASHBOARD_TAB_STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isDashboardTab(stored)) setStoredTab(stored);
  }, [tabParam]);

  const isAdmin = session?.user.role === "admin";
  const requestedTab: DashboardTab = isDashboardTab(tabParam)
    ? tabParam
    : (storedTab ?? "meetings");
  // Non-admins can't land on an admin-only tab, even via a stale ?tab= or
  // sessionStorage value from when they were promoted/demoted.
  const activeTab: DashboardTab =
    ADMIN_ONLY_TABS.includes(requestedTab) && !isAdmin ? "meetings" : requestedTab;

  const handleTabChange = (tab: DashboardTab) => {
    sessionStorage.setItem(DASHBOARD_TAB_STORAGE_KEY, tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  if (!session?.user) {
    return <SignInScreen />;
  }

  return (
    <div className="min-h-screen bg-md-surface">
      <DashboardHeader session={session} />

      <div className="flex flex-col sm:flex-row">
        <Sidebar active={activeTab} onChange={handleTabChange} role={session.user.role} />

        <main className="flex-1 min-w-0">
          <div className="mx-auto w-full max-w-5xl px-4 sm:px-8 py-6 sm:py-10">
            {activeTab === "meetings" && <MeetingsTab session={session} />}
            {activeTab === "webinars" && <WebinarsTab session={session} />}
            {activeTab === "api-keys" && <ApiKeysTab />}
            {activeTab === "recordings" && <RecordingsTab isAdmin={isAdmin} />}
            {activeTab === "overview" && isAdmin && <OverviewTab />}
            {activeTab === "users" && isAdmin && <UsersTab currentUserId={session.user.id} />}
          </div>
        </main>
      </div>
    </div>
  );
}
