import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { AuthenticatedRequest, NextMiddleware } from "../types/auth.types";
import { dbConnect } from "../utils/db-connect";
import User, { IUserDocument } from "../models/user-model";

export interface UserAuthenticatedRequest extends AuthenticatedRequest {
  user?: IUserDocument;
}

/**
 * User Authentication Middleware.
 * Validates user session using custom JWT and attaches user to request.
 * This is different from the API key/secret authentication middleware.
 */
export async function userAuthMiddleware(
  request: UserAuthenticatedRequest,
  next: NextMiddleware,
): Promise<Response> {
  try {
    const sessionToken = request.cookies.get("session")?.value;

    if (!sessionToken) {
      return NextResponse.json({ error: "Unauthorized: Please sign in" }, { status: 401 });
    }

    const secret = new TextEncoder().encode(process.env.AUTH_SECRET || "fallback-secret-change-me");
    const { payload } = await jwtVerify(sessionToken, secret);

    if (!payload.userId) {
      return NextResponse.json({ error: "Unauthorized: Invalid session" }, { status: 401 });
    }

    await dbConnect();

    const user = await User.findById(payload.userId as string);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized: User not found" }, { status: 401 });
    }

    // Attach user to request
    request.user = user;

    return await next();
  } catch (error) {
    console.error("User auth middleware error:", error);
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }
}
