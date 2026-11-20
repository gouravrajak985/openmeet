"use client";

import { Video, Radio, KeyRound, Film, LayoutDashboard, Users } from "lucide-react";
import type { UserRole } from "@/server/models/user-model";

export type DashboardTab =
  "meetings" | "webinars" | "api-keys" | "recordings" | "overview" | "users";

export const DASHBOARD_TAB_STORAGE_KEY = "sherymeet:dashboard:lastTab";

export const DASHBOARD_TABS: DashboardTab[] = [
  "meetings",
  "webinars",
  "recordings",
  "api-keys",
  "overview",
  "users",
];

/** Tabs only an admin may be on — anyone else falls back to "meetings". */
export const ADMIN_ONLY_TABS: DashboardTab[] = ["overview", "users"];

export function isDashboardTab(value: string | null | undefined): value is DashboardTab {
  return DASHBOARD_TABS.includes(value as DashboardTab);
}

type NavItem = { key: DashboardTab; label: string; icon: typeof Video };

const SESSION_GROUP: { label: string; items: NavItem[] } = {
  label: "Sessions",
  items: [
    { key: "meetings", label: "Meetings", icon: Video },
    { key: "webinars", label: "Webinars", icon: Radio },
    { key: "recordings", label: "Recordings", icon: Film },
  ],
};

const DEVELOPER_GROUP: { label: string; items: NavItem[] } = {
  label: "Developers",
  items: [{ key: "api-keys", label: "API keys", icon: KeyRound }],
};

const ADMIN_GROUP: { label: string; items: NavItem[] } = {
  label: "Admin",
  items: [
    { key: "overview", label: "Overview", icon: LayoutDashboard },
    { key: "users", label: "Users", icon: Users },
  ],
};

interface SidebarProps {
  active: DashboardTab;
  onChange: (tab: DashboardTab) => void;
  role: UserRole;
}

function NavButton({
  item,
  isActive,
  onChange,
  compact,
}: {
  item: NavItem;
  isActive: boolean;
  onChange: (tab: DashboardTab) => void;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onChange(item.key)}
      aria-current={isActive ? "page" : undefined}
      className={`relative flex items-center gap-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
        compact ? "px-3.5 py-2 rounded-full" : "w-full px-3 py-2.5 rounded-xl"
      } ${
        isActive
          ? "bg-md-primary/15 text-md-primary"
          : "text-md-on-surface-variant hover:bg-md-surface-container-high hover:text-md-on-surface"
      }`}
    >
      {!compact && isActive && (
        <span
          className="absolute -left-3 top-2 bottom-2 w-1 rounded-r-full bg-md-primary"
          aria-hidden
        />
      )}
      <Icon className="w-4 h-4 shrink-0" />
      {item.label}
    </button>
  );
}

export default function Sidebar({ active, onChange, role }: SidebarProps) {
  const navGroups =
    role === "admin"
      ? [SESSION_GROUP, DEVELOPER_GROUP, ADMIN_GROUP]
      : [SESSION_GROUP, DEVELOPER_GROUP];
  const allItems = navGroups.flatMap((g) => g.items);

  return (
    <>
      {/* Mobile: one scrollable row of tabs that stays under the header */}
      <nav
        aria-label="Dashboard sections"
        className="sm:hidden sticky top-14 z-30 border-b border-md-outline-variant bg-md-surface/95 backdrop-blur"
      >
        <ul className="flex gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar">
          {allItems.map((item) => (
            <li key={item.key} className="shrink-0">
              <NavButton item={item} isActive={active === item.key} onChange={onChange} compact />
            </li>
          ))}
        </ul>
      </nav>

      {/* Desktop: fixed-height rail that stays put while the content scrolls */}
      <nav
        aria-label="Dashboard sections"
        className="hidden sm:flex flex-col w-60 shrink-0 sticky top-16 h-[calc(100vh-4rem)] border-r border-md-outline-variant bg-md-surface-container-low"
      >
        <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="px-3 mb-1.5 text-xs font-medium text-md-on-surface-variant/80">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.key}>
                    <NavButton item={item} isActive={active === item.key} onChange={onChange} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </>
  );
}
