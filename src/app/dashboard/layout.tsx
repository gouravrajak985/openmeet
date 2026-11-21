import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { DashboardSessionProvider } from "@/components/dashboard/DashboardSessionContext";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  // "user" role accounts (the default for every sign-up, and every account
  // that existed before roles were introduced) never see the dashboard —
  // only the public landing page, until an admin promotes them.
  // Signed out: the landing page has the "Log in" button (and "Join now").
  if (!session?.user || session.user.role === "user") {
    redirect("/");
  }
  return <DashboardSessionProvider session={session}>{children}</DashboardSessionProvider>;
}
