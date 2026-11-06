// Shared environment and helpers for the server-side test files.
// Import this FIRST: config.ts parses process.env when it is first imported.
import mongoose from "mongoose";
import { SignJWT } from "jose";
import { AccessToken } from "livekit-server-sdk";
import { NextRequest } from "next/server.js";

Object.assign(process.env, {
  NODE_ENV: "test",
  LIVEKIT_API_KEY: "test-key",
  LIVEKIT_API_SECRET: "test-secret-with-at-least-32-characters",
  LIVEKIT_URL: "https://livekit.example.test",
  NEXT_PUBLIC_LIVEKIT_URL: "wss://livekit.example.test",
  NEXT_PUBLIC_API_URL: "https://app.example.test",
  MONGODB_URI: "mongodb://127.0.0.1/test",
  REDIS_URL: "redis://127.0.0.1:6379",
  ENCRYPTION_MASTER_KEY: "x".repeat(32),
  AUTH_SECRET: "test-auth-secret-with-at-least-32-characters",
  MSG91_AUTH_KEY: "test-msg91-key",
  MSG91_TEMPLATE_ID: "test-template",
  OTP_EXPIRY_MINUTES: "5",
  LOG_LEVEL: "error",
});

// No real Mongo or Redis: dbConnect() reuses this cached connection, and the
// store only needs to answer rate-limit checks.
global.mongooseCached = { conn: mongoose, promise: null };
global.appStoreSingleton = {
  checkRateLimit: async () => ({ allowed: true, remaining: 29, reset: 60 }),
};

export const APP = "https://app.example.test";

/** A LiveKit room token like the ones SheryMeet issues. */
export async function roomToken({
  room = "room-a",
  identity = "host",
  role = "host",
  roomAdmin = role === "host" || role === "co_host",
  ttl = 60,
} = {}) {
  const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity,
    name: identity,
    ttl,
    metadata: JSON.stringify({ participant: { name: identity, role } }),
  });
  at.addGrant({ room, roomJoin: true, roomAdmin });
  return at.toJwt();
}

/** The dashboard "session" cookie that userAuthMiddleware verifies. */
export async function sessionCookie(userId) {
  const jwt = await new SignJWT({ userId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET));
  return `session=${jwt}`;
}

/** JSON request to an app route. */
export function jsonRequest(path, { method = "POST", body, headers = {} } = {}) {
  return new NextRequest(`${APP}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Restores every stub created through it, newest first. */
export function stubs() {
  const list = [];
  return {
    add(stub) {
      list.push(stub);
      return stub;
    },
    restore() {
      list.reverse().forEach((stub) => stub.mock.restore());
      list.length = 0;
    },
  };
}

/** Builds a fetch Response with a JSON body. */
export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
