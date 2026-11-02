import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/**
 * GET /api/v1/auth/google
 * Initiates Google OAuth flow
 * Query params:
 *   - redirect: URL to redirect to after successful authentication
 */
export async function GET(request: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const baseUrl = process.env.AUTH_URL || "http://localhost:3000";
  const redirectUri = `${baseUrl}/api/v1/auth/google/callback`;

  // Get optional redirect URL from query params
  const redirectAfterLogin = request.nextUrl.searchParams.get("redirect");

  // Validate redirect URL - only allow relative paths (not protocol-relative)
  const isValidRedirect =
    redirectAfterLogin &&
    redirectAfterLogin.startsWith("/") &&
    !redirectAfterLogin.startsWith("//");

  if (!clientId) {
    return NextResponse.json({ error: "Google OAuth not configured" }, { status: 500 });
  }

  // Generate state for CSRF protection
  const state = crypto.randomBytes(32).toString("hex");

  // Store state in cookie for verification
  const response = NextResponse.redirect(
    `${GOOGLE_AUTH_URL}?` +
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        access_type: "offline",
        prompt: "consent",
      }).toString(),
  );

  response.cookies.set("oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 10, // 10 minutes
    path: "/",
  });

  // Store redirect URL in cookie only if valid (relative path)
  if (isValidRedirect) {
    response.cookies.set("oauth_redirect", redirectAfterLogin, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 10, // 10 minutes
      path: "/",
    });
  }

  return response;
}
