import { NextRequest, NextResponse } from "next/server";

/**
 * POST /api/v1/auth/signout
 * Signs out the current user by clearing the session cookie
 */
export async function POST(request: NextRequest) {
  const baseUrl = process.env.AUTH_URL || "http://localhost:3000";

  const response = NextResponse.json({ success: true });

  response.cookies.delete("session");

  return response;
}

/**
 * GET /api/v1/auth/signout
 * Signs out and redirects to dashboard
 */
export async function GET(request: NextRequest) {
  const baseUrl = process.env.AUTH_URL || "http://localhost:3000";

  const response = NextResponse.redirect(`${baseUrl}/dashboard`);

  response.cookies.delete("session");

  return response;
}
