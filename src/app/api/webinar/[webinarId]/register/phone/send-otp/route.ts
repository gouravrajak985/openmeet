import { z } from "zod";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { getStore } from "@/server/utils/store";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { WebinarRegistrationDao } from "@/server/dao/webinar-registration-dao";
import {
  ConferenceRoomType,
  JoinType,
  RegistrationMethod,
  StatusType,
} from "@/server/types/conferenceroom.types";
import {
  sendOtp,
  normalizePhone,
  isValidIndianPhone,
  isMsg91Configured,
} from "@/server/utils/msg91";

const sendOtpSchema = z.object({
  phone: z.string().min(10, "Phone number is required").max(15),
});

function getWebinarIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/register/phone/send-otp — webinarId follows "webinar"
  const index = segments.indexOf("webinar");
  return index === -1 ? null : segments[index + 1] || null;
}

/**
 * POST /api/webinar/[webinarId]/register/phone/send-otp
 * Send OTP for phone-based webinar registration.
 */
async function sendOtpHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    if (!isMsg91Configured()) {
      throw new ApiError("Phone registration is not configured", 503);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    const { phone } = request.validatedBody as z.infer<typeof sendOtpSchema>;
    const normalizedPhone = normalizePhone(phone);

    if (!isValidIndianPhone(normalizedPhone)) {
      throw new ApiError(
        "Invalid phone number. Please enter a valid 10-digit Indian mobile number.",
        400,
      );
    }

    // Limit SMS per number before any lookup (each send opens new verify attempts).
    const sends = await getStore().checkRateLimit(`otp-send:${normalizedPhone}`, 3, 10 * 60);
    if (!sends.allowed) {
      throw new ApiError("Too many OTP requests. Please try again in a few minutes.", 429);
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

    // Check if phone is already registered and approved
    const existingRegistration = await WebinarRegistrationDao.getRegistrationByPhone(
      webinarId,
      normalizedPhone,
    );

    if (existingRegistration) {
      // Phone already registered - still send OTP for verification/rejoining
      // The verify endpoint will handle the logic
    }

    // Send OTP
    const result = await sendOtp(normalizedPhone);
    if (!result.success) {
      throw new ApiError(result.error || "Failed to send OTP", 500);
    }

    return ApiResponse.success({ phone: normalizedPhone }, "OTP sent successfully");
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to send OTP");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, validateBodyMiddleware(sendOtpSchema)],
  sendOtpHandler,
);
