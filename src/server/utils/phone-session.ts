import crypto from "crypto";
import { config } from "./config";

/**
 * Signed session for phone-registered webinar attendees, so they can rejoin
 * without a new OTP until the webinar ends.
 *
 * The cookie value is `<phone>.<hmac>`, where the HMAC covers the webinar ID
 * and the phone number. A hand-written cookie (a raw number, or a value
 * copied from another webinar) fails verification, so the session endpoint
 * never issues a join token without a prior OTP verification.
 */

export function phoneSessionCookieName(webinarId: string): string {
  return `webinar_phone_${webinarId}`;
}

function signature(webinarId: string, phone: string): string {
  const secret = config.AUTH_SECRET || config.LIVEKIT_API_SECRET;
  return crypto
    .createHmac("sha256", secret)
    .update(`webinar-phone-session:${webinarId}:${phone}`)
    .digest("base64url");
}

/** Cookie value for a phone number that just passed OTP verification. */
export function signPhoneSession(webinarId: string, phone: string): string {
  return `${phone}.${signature(webinarId, phone)}`;
}

/** Returns the verified phone number, or null for a missing/forged value. */
export function readPhoneSession(webinarId: string, value: string | undefined): string | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot === -1) return null;
  const phone = value.slice(0, dot);
  const provided = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(signature(webinarId, phone));
  if (!/^\d{10}$/.test(phone)) return null;
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return null;
  }
  return phone;
}
