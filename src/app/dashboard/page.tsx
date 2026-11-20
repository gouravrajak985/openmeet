import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import DashboardClient from "./DashboardClient";

export default async function DashboardPage() {
  const session = await getSession();

  return (
    <Suspense fallback={<div className="min-h-screen bg-md-surface" />}>
      <DashboardClient session={session} />
    </Suspense>
  );
}
