import { NextResponse } from "next/server";
import { NextMiddleware } from "../types/auth.types";
import { UserAuthenticatedRequest } from "./user-auth-middleware";

/**
 * Blocks "user" role accounts from every /api/dashboard/* route. Must run
 * after userAuthMiddleware, which attaches request.user.
 *
 * "user" is the default role for new sign-ups and for every account that
 * existed before roles were introduced — they're locked out until an admin
 * promotes them to "client" or "admin" from the dashboard.
 */
export async function dashboardAccessMiddleware(
  request: UserAuthenticatedRequest,
  next: NextMiddleware,
): Promise<Response> {
  const role = request.user?.role ?? "user";
  if (role === "user") {
    return NextResponse.json(
      { error: "Forbidden: your account doesn't have dashboard access" },
      { status: 403 },
    );
  }
  return await next();
}

/**
 * Restricts a route to admin accounts only. Must run after
 * userAuthMiddleware (and is typically paired after dashboardAccessMiddleware,
 * though it re-checks independently so the ordering isn't load-bearing).
 */
export async function requireAdminMiddleware(
  request: UserAuthenticatedRequest,
  next: NextMiddleware,
): Promise<Response> {
  const role = request.user?.role ?? "user";
  if (role !== "admin") {
    return NextResponse.json({ error: "Forbidden: admin access required" }, { status: 403 });
  }
  return await next();
}
