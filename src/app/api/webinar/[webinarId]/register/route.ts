import { z } from "zod";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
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

const registerSchema = z.object({
  name: z.string().min(1, "Name is required").max(100, "Name too long"),
});

function getWebinarIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/register — webinarId is third-to-last
  return segments[segments.length - 2] || null;
}

/**
 * POST /api/webinar/[webinarId]/register
 * Register for a webinar. Requires user authentication.
 * Only works for webinars with registered join type.
 */
async function registerHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    const { name } = request.validatedBody as z.infer<typeof registerSchema>;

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

    // Check if Google registration is allowed
    if (webinar.registrationMethod === RegistrationMethod.Phone) {
      throw new ApiError("This webinar requires phone registration", 400);
    }

    // Check if webinar has ended
    if (webinar.status === StatusType.Ended) {
      throw new ApiError("This webinar has already ended", 400);
    }

    // Check if user is already registered
    const existingRegistration = await WebinarRegistrationDao.getRegistrationByUser(
      webinarId,
      user._id.toString(),
    );

    if (existingRegistration) {
      // Return existing registration status
      return ApiResponse.success(
        {
          registrationId: existingRegistration._id.toString(),
          status: existingRegistration.status,
          name: existingRegistration.name,
          email: existingRegistration.email,
          registeredAt: existingRegistration.registeredAt,
          alreadyRegistered: true,
        },
        "You are already registered for this webinar",
      );
    }

    // Check if email is in pre-approved list
    const isPreApproved = await WebinarAllowlistDao.isAllowed(
      webinarId,
      AllowlistType.Email,
      user.email,
    );

    // Create new registration (email from authenticated session, not user input)
    const registration = await WebinarRegistrationDao.createRegistration({
      webinarId,
      userId: user._id.toString(),
      name: name.trim(),
      email: user.email, // Always use email from authenticated session
      status: isPreApproved ? RegistrationStatus.Approved : RegistrationStatus.Pending,
    });

    if (!registration) {
      throw new ApiError("Failed to create registration", 500);
    }

    const message = isPreApproved
      ? "Registration approved! You can now join the webinar."
      : "Registration submitted successfully. Please wait for host approval.";

    return ApiResponse.success(
      {
        registrationId: registration._id.toString(),
        status: registration.status,
        name: registration.name,
        email: registration.email,
        registeredAt: registration.registeredAt,
        alreadyRegistered: false,
        autoApproved: isPreApproved,
      },
      message,
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to register for webinar");
  }
}

export const POST = runMiddlewares(
  [
    requestIdMiddleware,
    ipRateLimitMiddleware,
    userAuthMiddleware,
    validateBodyMiddleware(registerSchema),
  ],
  registerHandler,
);
