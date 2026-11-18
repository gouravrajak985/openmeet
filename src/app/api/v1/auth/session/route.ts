import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { dbConnect } from "@/server/utils/db-connect";
import User from "@/server/models/user-model";

/**
 * GET /api/v1/auth/session
 * Returns the current user session
 */
export async function GET(request: NextRequest) {
  const sessionToken = request.cookies.get("session")?.value;

  if (!sessionToken) {
    return NextResponse.json({ user: null });
  }

  try {
    const secret = new TextEncoder().encode(process.env.AUTH_SECRET || "fallback-secret-change-me");
    const { payload } = await jwtVerify(sessionToken, secret);

    // Get fresh user data from DB
    await dbConnect();
    const user = await User.findById(payload.userId).lean();

    if (!user) {
      return NextResponse.json({ user: null });
    }

    return NextResponse.json({
      user: {
        id: String(user._id),
        email: user.email,
        name: user.name,
        image: user.image,
        wallet: { coins: user.wallet?.coins ?? 0 },
      },
    });
  } catch (error) {
    console.error("Session verification error:", error);
    return NextResponse.json({ user: null });
  }
}
