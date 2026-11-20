"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Session } from "@/lib/auth";

const DashboardSessionContext = createContext<Session | null>(null);

export function DashboardSessionProvider({
  session,
  children,
}: {
  session: Session | null;
  children: ReactNode;
}) {
  return (
    <DashboardSessionContext.Provider value={session}>{children}</DashboardSessionContext.Provider>
  );
}

/** The signed-in session, read once by the dashboard layout on the server. */
export function useDashboardSession() {
  return useContext(DashboardSessionContext);
}
