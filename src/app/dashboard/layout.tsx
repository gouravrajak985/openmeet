import type { ReactNode } from "react";
import { getSession } from "@/lib/auth";
import { DashboardSessionProvider } from "@/components/dashboard/DashboardSessionContext";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  return <DashboardSessionProvider session={session}>{children}</DashboardSessionProvider>;
}
