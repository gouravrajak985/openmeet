import { z } from "zod";
import { cookies } from "next/headers";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { getStore } from "@/server/utils/store";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { WebinarRegistrationDao } from "@/server/dao/webinar-registration-dao";
import { WebinarAllowlistDao } from "@/server/dao/webinar-allowlist-dao";
import {
  ConferenceRoomType,
  JoinType,
  RegistrationMethod,
  StatusType,
} from "@/server/types/conferenceroom.types";
import { RegistrationStatus } from "@/server/models/webinar-registration";
import { AllowlistType } from "@/server/models/webinar-allowlist";
import {
  verifyOtp,
  normalizePhone,
  isValidIndianPhone,
  isMsg91Configured,
} from "@/server/utils/msg91";
import { generateToken } from "@/server/services/livekit/generate-token";
import { phoneSessionCookieName, signPhoneSession } from "@/server/utils/phone-session";
import { IParticipant, ParticipantRole } from "@/types/roles";

const verifyOtpSchema = z.object({
  phone: z.string().min(10, "Phone number is required").max(15),
  otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits"),
  name: z.string().min(1, "Name is required").max(100, "Name too long"),
});

/** Verify attempts allowed per phone number within one OTP lifetime. */
const OTP_VERIFY_ATTEMPTS = 5;

function getWebinarIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/register/phone/verify — webinarId follows "webinar"
  const index = segments.indexOf("webinar");
  return index === -1 ? null : segments[index + 1] || null;
}

/**
 * POST /api/webinar/[webinarId]/register/phone/verify
 * Verify OTP and complete phone-based webinar registration.
 */
async function verifyOtpHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    if (!isMsg91Configured()) {
      throw new ApiError("Phone registration is not configured", 503);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    const { phone, otp, name } = request.validatedBody as z.infer<typeof verifyOtpSchema>;
    const normalizedPhone = normalizePhone(phone);

    if (!isValidIndianPhone(normalizedPhone)) {
      throw new ApiError("Invalid phone number", 400);
    }

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify it's a webinar with registered join type
    if (webinar.type !== ConferenceRoomType.Webinar) {
      throw new ApiError("This is not a webinar", 400);
    }

    if (webinar.joinType !== JoinType.Registered) {
      throw new ApiError("This webinar does not require registration", 400);
    }

    // Verify phone registration is allowed
    if (
      webinar.registrationMethod !== RegistrationMethod.Phone &&
      webinar.registrationMethod !== RegistrationMethod.Either
    ) {
      throw new ApiError("Phone registration is not enabled for this webinar", 400);
    }

    // Check if webinar has ended
    if (webinar.status === StatusType.Ended) {
      throw new ApiError("This webinar has already ended", 400);
    }

    // Verify OTP with MSG91
    // A 6-digit code has 1,000,000 values: still cap guesses per number for the OTP's
    // lifetime, whatever IP or webinar they come from (MSG91 binds the OTP to
    // the number, so a per-webinar key could be bypassed by switching IDs).
    const attempts = await getStore().checkRateLimit(
      `otp-verify:${normalizedPhone}`,
      OTP_VERIFY_ATTEMPTS,
      config.OTP_EXPIRY_MINUTES * 60,
    );
    if (!attempts.allowed) {
      throw new ApiError("Too many attempts. Please request a new OTP later.", 429);
    }

    const otpResult = await verifyOtp(normalizedPhone, otp);
    if (!otpResult.success) {
      throw new ApiError(otpResult.error || "Invalid OTP", 400);
    }

    // Check if already registered
    let registration = await WebinarRegistrationDao.getRegistrationByPhone(
      webinarId,
      normalizedPhone,
    );

    if (registration) {
      // Already registered - check status
      if (registration.status === RegistrationStatus.Rejected) {
        throw new ApiError("Your registration has been rejected", 403);
      }

      // If approved, generate token and redirect
      if (registration.status === RegistrationStatus.Approved) {
        const token = await generateTokenForPhone(webinarId, normalizedPhone, registration.name);
        await setPhoneSession(webinarId, normalizedPhone);

        return ApiResponse.success({
          status: "approved",
          token,
          name: registration.name,
          registrationId: registration._id.toString(),
        });
      }

      // Still pending: keep a session so a manual refresh can check approval.
      await setPhoneSession(webinarId, normalizedPhone);
      return ApiResponse.success({
        status: "pending",
        name: registration.name,
        registrationId: registration._id.toString(),
        message: "Your registration is pending approval. Please refresh to check status.",
      });
    }

    // New registration - check if phone is in pre-approved list
    const isPreApproved = await WebinarAllowlistDao.isAllowed(
      webinarId,
      AllowlistType.Phone,
      normalizedPhone,
    );

    // Create registration
    registration = await WebinarRegistrationDao.createRegistration({
      webinarId,
      userId: null,
      name: name.trim(),
      phone: normalizedPhone,
      status: isPreApproved ? RegistrationStatus.Approved : RegistrationStatus.Pending,
    });

    if (!registration) {
      throw new ApiError("Failed to create registration", 500);
    }

    // If pre-approved, generate token and set session
    if (isPreApproved) {
      const token = await generateTokenForPhone(webinarId, normalizedPhone, name);
      await setPhoneSession(webinarId, normalizedPhone);

      return ApiResponse.success({
        status: "approved",
        token,
        name: registration.name,
        registrationId: registration._id.toString(),
        autoApproved: true,
      });
    }

    // Not pre-approved - pending. The session lets a manual refresh check
    // approval without another OTP.
    await setPhoneSession(webinarId, normalizedPhone);
    return ApiResponse.success({
      status: "pending",
      name: registration.name,
      registrationId: registration._id.toString(),
      message: "Registration submitted. Please wait for host approval.",
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to verify OTP");
  }
}

async function generateTokenForPhone(
  webinarId: string,
  phone: string,
  name: string,
): Promise<string> {
  const participant: IParticipant = {
    name,
    role: ParticipantRole.PARTICIPANT,
  };

  const token = await generateToken({
    roomId: webinarId,
    participant,
    identity: `phone_${phone}`,
  });

  if (!token) {
    throw new ApiError("Failed to generate access token", 500);
  }

  return token;
}

async function setPhoneSession(webinarId: string, phone: string): Promise<void> {
  const cookieStore = await cookies();

  // Signed (HMAC over webinarId + phone): a hand-written or copied value is
  // rejected by the session endpoint. Ends when the webinar ends (the session
  // endpoint checks status) or the browser closes.
  cookieStore.set(phoneSessionCookieName(webinarId), signPhoneSession(webinarId, phone), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    // No maxAge = session cookie (expires when browser closes)
  });
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, validateBodyMiddleware(verifyOtpSchema)],
  verifyOtpHandler,
);
