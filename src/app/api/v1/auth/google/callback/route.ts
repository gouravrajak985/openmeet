import { NextRequest, NextResponse } from "next/server";
import { dbConnect } from "@/server/utils/db-connect";
import User from "@/server/models/user-model";
import { SignJWT } from "jose";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

/**
 * GET /api/v1/auth/google/callback
 * Handles Google OAuth callback, exchanges code for tokens, creates/updates user
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");
  const baseUrl = process.env.AUTH_URL || "http://localhost:3000";

  // Check for OAuth errors
  if (error) {
    console.error("Google OAuth error:", error);
    return NextResponse.redirect(`${baseUrl}/dashboard?error=oauth_error`);
  }

  // Validate required params
  if (!code || !state) {
    return NextResponse.redirect(`${baseUrl}/dashboard?error=missing_params`);
  }

  // Verify state matches cookie
  const storedState = request.cookies.get("oauth_state")?.value;
  if (!storedState || storedState !== state) {
    return NextResponse.redirect(`${baseUrl}/dashboard?error=invalid_state`);
  }

  try {
    const clientId = process.env.GOOGLE_CLIENT_ID!;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;
    const redirectUri = `${baseUrl}/api/v1/auth/google/callback`;

    // Exchange code for tokens
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error("Token exchange failed:", errorData);
      return NextResponse.redirect(`${baseUrl}/dashboard?error=token_exchange_failed`);
    }

    const tokens = await tokenResponse.json();

    // Get user info from Google
    const userInfoResponse = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });

    if (!userInfoResponse.ok) {
      return NextResponse.redirect(`${baseUrl}/dashboard?error=userinfo_failed`);
    }

    const googleUser = await userInfoResponse.json();

    // Create or update user in database
    await dbConnect();

    let user = await User.findOne({ googleId: googleUser.id }).lean();

    if (!user) {
      const newUser = await User.create({
        email: googleUser.email,
        name: googleUser.name,
        image: googleUser.picture,
        googleId: googleUser.id,
        wallet: { coins: 0 },
      });
      user = newUser.toObject();
    } else {
      const updatedUser = await User.findOneAndUpdate(
        { googleId: googleUser.id },
        {
          name: googleUser.name,
          image: googleUser.picture,
        },
        { new: true },
      ).lean();
      user = updatedUser;
    }

    if (!user) {
      return NextResponse.redirect(`${baseUrl}/dashboard?error=user_creation_failed`);
    }

    // Create session JWT
    const secret = new TextEncoder().encode(process.env.AUTH_SECRET || "fallback-secret-change-me");

    const sessionToken = await new SignJWT({
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      image: user.image,
      googleId: user.googleId,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(secret);

    // Check for redirect URL from cookie and validate it
    const redirectUrl = request.cookies.get("oauth_redirect")?.value;
    let finalRedirect = `${baseUrl}/dashboard`;

    // Only allow relative paths that start with / but not // (protocol-relative URLs)
    if (redirectUrl && redirectUrl.startsWith("/") && !redirectUrl.startsWith("//")) {
      finalRedirect = `${baseUrl}${redirectUrl}`;
    }

    // Redirect to the specified URL or dashboard with session cookie
    const response = NextResponse.redirect(finalRedirect);

    response.cookies.set("session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7, // 7 days
      path: "/",
    });

    // Clear OAuth state and redirect cookies
    response.cookies.delete("oauth_state");
    response.cookies.delete("oauth_redirect");

    return response;
  } catch (error) {
    console.error("OAuth callback error:", error);
    return NextResponse.redirect(`${baseUrl}/dashboard?error=callback_error`);
  }
}
