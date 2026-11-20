import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { dbConnect } from "@/server/utils/db-connect";
import User, { IUserDocument, UserRole } from "@/server/models/user-model";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image?: string;
  wallet: {
    coins: number;
  };
  role: UserRole;
}

export interface Session {
  user: SessionUser;
}

/**
 * Get the current session from cookies (for server components)
 */
export async function getSession(): Promise<Session | null> {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("session")?.value;

  if (!sessionToken) {
    return null;
  }

  try {
    const secret = new TextEncoder().encode(process.env.AUTH_SECRET || "fallback-secret-change-me");
    const { payload } = await jwtVerify(sessionToken, secret);

    await dbConnect();
    const user = await User.findById(payload.userId).lean();

    if (!user) {
      return null;
    }

    return {
      user: {
        id: String(user._id),
        email: user.email,
        name: user.name,
        image: user.image,
        wallet: { coins: user.wallet?.coins ?? 0 },
        // Accounts that predate the role field (every account before this
        // change) read as "user" here until an admin promotes them.
        role: user.role ?? "user",
      },
    };
  } catch (error) {
    console.error("Session verification error:", error);
    return null;
  }
}

/**
 * Get user from session token (for API routes)
 */
export async function getUserFromToken(sessionToken: string): Promise<IUserDocument | null> {
  try {
    const secret = new TextEncoder().encode(process.env.AUTH_SECRET || "fallback-secret-change-me");
    const { payload } = await jwtVerify(sessionToken, secret);

    await dbConnect();
    const user = await User.findById(payload.userId);

    return user;
  } catch (error) {
    return null;
  }
}
