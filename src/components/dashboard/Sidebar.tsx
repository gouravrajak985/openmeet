"use client";

import { Video, Radio, KeyRound, Film } from "lucide-react";

export type DashboardTab = "meetings" | "webinars" | "api-keys" | "recordings";

export const DASHBOARD_TAB_STORAGE_KEY = "sherymeet:dashboard:lastTab";

const NAV_ITEMS: { key: DashboardTab; label: string; icon: typeof Video }[] = [
  { key: "meetings", label: "Meetings", icon: Video },
  { key: "webinars", label: "Webinars", icon: Radio },
  { key: "api-keys", label: "API Keys", icon: KeyRound },
  { key: "recordings", label: "Recordings", icon: Film },
];

interface SidebarProps {
  active: DashboardTab;
  onChange: (tab: DashboardTab) => void;
}

export default function Sidebar({ active, onChange }: SidebarProps) {
  return (
    <nav className="w-full sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-md-outline-variant bg-md-surface-container-low">
      <ul className="flex sm:flex-col gap-1 p-2 sm:p-3 overflow-x-auto sm:overflow-visible">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <li key={item.key} className="shrink-0">
              <button
                type="button"
                onClick={() => onChange(item.key)}
                aria-current={isActive ? "page" : undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? "bg-md-primary/15 text-md-primary"
                    : "text-md-on-surface-variant hover:bg-md-surface-container-high hover:text-md-on-surface"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
