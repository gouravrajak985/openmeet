import { cookies } from "next/headers";
import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { WebinarRegistrationDao } from "@/server/dao/webinar-registration-dao";
import { StatusType } from "@/server/types/conferenceroom.types";
import { RegistrationStatus } from "@/server/models/webinar-registration";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { phoneSessionCookieName, readPhoneSession } from "@/server/utils/phone-session";

function getWebinarIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/register/phone/session — webinarId follows "webinar"
  const index = segments.indexOf("webinar");
  return index === -1 ? null : segments[index + 1] || null;
}

/**
 * GET /api/webinar/[webinarId]/register/phone/session
 * Check if user has a valid phone session and can rejoin without OTP.
 */
async function getSessionHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      return ApiResponse.success({ hasSession: false });
    }

    const cookieStore = await cookies();
    const cookieName = phoneSessionCookieName(webinarId);
    const cookieValue = cookieStore.get(cookieName)?.value;

    if (!cookieValue) {
      return ApiResponse.success({ hasSession: false });
    }

    // Only a value signed by the verify endpoint (after a correct OTP) counts.
    const phone = readPhoneSession(webinarId, cookieValue);
    if (!phone) {
      cookieStore.delete(cookieName);
      return ApiResponse.success({ hasSession: false, reason: "invalid_session" });
    }

    // Check if webinar still exists and hasn't ended
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar || webinar.status === StatusType.Ended) {
      // Clear the session cookie
      cookieStore.delete(cookieName);
      return ApiResponse.success({ hasSession: false, reason: "webinar_ended" });
    }

    // Check if registration is still valid
    const registration = await WebinarRegistrationDao.getRegistrationByPhone(webinarId, phone);
    if (!registration) {
      cookieStore.delete(cookieName);
      return ApiResponse.success({ hasSession: false, reason: "registration_not_found" });
    }

    if (registration.status === RegistrationStatus.Rejected) {
      cookieStore.delete(cookieName);
      return ApiResponse.success({ hasSession: false, reason: "registration_rejected" });
    }

    if (registration.status === RegistrationStatus.Pending) {
      return ApiResponse.success({
        hasSession: true,
        status: "pending",
        name: registration.name,
        phone,
      });
    }

    // Approved - generate token for rejoin
    const participant: IParticipant = {
      name: registration.name,
      role: ParticipantRole.PARTICIPANT,
    };

    const token = await generateToken({
      roomId: webinarId,
      participant,
      identity: `phone_${phone}`,
      room: webinar, // already loaded above
    });

    return ApiResponse.success({
      hasSession: true,
      status: "approved",
      name: registration.name,
      phone,
      token,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to check session");
  }
}

export const GET = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], getSessionHandler);
