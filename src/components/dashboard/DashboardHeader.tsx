"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Coins, LogOut, ChevronDown } from "lucide-react";
import type { Session } from "@/lib/auth";

const signOut = async () => {
  await fetch("/api/v1/auth/signout", { method: "POST" });
  window.location.href = "/dashboard";
};

function initials(name?: string | null) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function UserMenu({ user }: { user: NonNullable<Session["user"]> }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full p-1 pr-2 hover:bg-md-surface-container-high transition-colors"
      >
        {user.image ? (
          <Image
            src={user.image}
            alt=""
            width={32}
            height={32}
            className="w-8 h-8 rounded-full"
            unoptimized
          />
        ) : (
          <span className="w-8 h-8 rounded-full bg-md-secondary-container text-md-on-secondary-container text-xs font-semibold flex items-center justify-center">
            {initials(user.name)}
          </span>
        )}
        <span className="sr-only">Account menu for {user.name}</span>
        <ChevronDown
          className={`w-4 h-4 text-md-on-surface-variant transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 rounded-2xl border border-md-outline-variant bg-md-surface-container-high shadow-2xl p-2 animate-scale-in origin-top-right"
        >
          <div className="px-3 py-2.5">
            <p className="text-sm font-medium text-md-on-surface truncate">{user.name}</p>
            <p className="text-xs text-md-on-surface-variant truncate">{user.email}</p>
          </div>
          <div className="mx-3 my-1 flex items-center justify-between rounded-xl bg-md-surface-container px-3 py-2 sm:hidden">
            <span className="text-xs text-md-on-surface-variant">Coin balance</span>
            <span className="text-sm font-semibold text-md-on-surface">
              {user.wallet?.coins ?? 0}
            </span>
          </div>
          <div className="h-px bg-md-outline-variant my-1" />
          <button
            type="button"
            role="menuitem"
            onClick={signOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-md-on-surface hover:bg-md-surface-container-highest transition-colors"
          >
            <LogOut className="w-4 h-4 text-md-on-surface-variant" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Shared top bar for every dashboard screen, so the list view and the detail
 * views keep the same logo position, balance and account menu.
 */
export default function DashboardHeader({
  session,
  leading,
  actions,
}: {
  session: Session | null;
  /** Rendered before the logo, e.g. a back button. */
  leading?: ReactNode;
  /** Page-level actions, rendered before the balance. */
  actions?: ReactNode;
}) {
  const user = session?.user;
  const coins = user?.wallet?.coins ?? 0;

  return (
    <header className="sticky top-0 z-40 h-14 sm:h-16 border-b border-md-outline-variant bg-md-surface/90 backdrop-blur">
      <div className="h-full px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          {leading}
          <Link
            href="/dashboard"
            className="flex items-center gap-2 rounded-lg px-1 py-1"
            aria-label="Dashboard home"
          >
            <span className="text-lg sm:text-xl font-bold text-md-primary">SheryMeet</span>
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {actions}
          {user && (
            <>
              <div
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-md-surface-container border border-md-outline-variant"
                title="Coin balance. Creating a meeting or webinar needs at least 1 coin."
              >
                <Coins className="w-4 h-4 text-md-primary" aria-hidden />
                <span className="text-sm font-medium text-md-on-surface tabular-nums">{coins}</span>
                <span className="sr-only">coins</span>
              </div>
              <UserMenu user={user} />
            </>
          )}
        </div>
      </div>
    </header>
  );
}
