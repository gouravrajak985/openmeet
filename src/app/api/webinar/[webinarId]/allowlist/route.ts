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
import { WebinarAllowlistDao } from "@/server/dao/webinar-allowlist-dao";
import { isWebinarAdminUser } from "@/server/services/livekit/room-admin";
import { ConferenceRoomType, JoinType, StatusType } from "@/server/types/conferenceroom.types";
import { AllowlistType } from "@/server/models/webinar-allowlist";
import { normalizePhone } from "@/server/utils/msg91";

/** Import limits per request: thousands of entries, but not unbounded. */
const MAX_IMPORT_ENTRIES = 20000;
const MAX_IMPORT_CHARS = 1_000_000;

const importAllowlistSchema = z.object({
  type: z.enum(["email", "phone"]),
  // Pasted text (comma/newline separated) or an already split list.
  // Bounded so one request can't make the server parse or insert an
  // unbounded amount of data.
  values: z.union([
    z.string().min(1, "Values are required").max(MAX_IMPORT_CHARS, "Paste at most 1 MB at once"),
    z
      .array(z.string().max(320))
      .min(1, "Values are required")
      .max(MAX_IMPORT_ENTRIES, `Add at most ${MAX_IMPORT_ENTRIES} entries at once`),
  ]),
});

/** Most entries returned when listing one type (the list view loads them all). */
const MAX_LISTED_ENTRIES = 20000;

function getWebinarIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/allowlist — webinarId is third-to-last
  return segments[segments.length - 2] || null;
}

/**
 * Parse comma/newline separated values into an array.
 */
function parseValues(values: string | string[], type: "email" | "phone"): string[] {
  const items = (Array.isArray(values) ? values.join("\n") : values)
    .split(/[,;\n\r]+/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

  if (type === "phone") {
    return items.map((v) => normalizePhone(v)).filter((v) => v.length === 10);
  }

  // For emails, just lowercase and filter out invalid ones
  return items.map((v) => v.toLowerCase()).filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
}

/**
 * GET /api/webinar/[webinarId]/allowlist
 * Get allowlist stats for a webinar. Host only.
 */
async function getAllowlistHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify user is the host
    if (!(await isWebinarAdminUser(webinar, user))) {
      throw new ApiError("Only the webinar host can manage the allowlist", 403);
    }

    // Get stats
    const stats = await WebinarAllowlistDao.getStats(webinarId);

    // ?entries=email|phone lists that type's entries, newest first.
    const entriesParam = new URL(request.url).searchParams.get("entries");
    let entries: { value: string; createdAt: Date }[] | undefined;
    if (entriesParam === "email" || entriesParam === "phone") {
      const docs = await WebinarAllowlistDao.getEntries(
        webinarId,
        entriesParam === "email" ? AllowlistType.Email : AllowlistType.Phone,
        MAX_LISTED_ENTRIES,
      );
      entries = docs.map((doc) => ({ value: doc.value, createdAt: doc.createdAt }));
    }

    return ApiResponse.success({
      stats,
      registrationMethod: webinar.registrationMethod,
      status: webinar.status,
      ...(entries ? { entries } : {}),
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get allowlist");
  }
}

/**
 * POST /api/webinar/[webinarId]/allowlist
 * Import entries to allowlist. Host only.
 */
async function importAllowlistHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    const { type, values } = request.validatedBody as z.infer<typeof importAllowlistSchema>;

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify user is the host
    if (!(await isWebinarAdminUser(webinar, user))) {
      throw new ApiError("Only the webinar host can manage the allowlist", 403);
    }

    // Verify it's a webinar with registered join type
    if (webinar.type !== ConferenceRoomType.Webinar) {
      throw new ApiError("This is not a webinar", 400);
    }

    if (webinar.joinType !== JoinType.Registered) {
      throw new ApiError("This webinar does not require registration", 400);
    }

    // Check webinar hasn't ended
    if (webinar.status === StatusType.Ended) {
      throw new ApiError("Cannot modify allowlist for ended webinar", 400);
    }

    // Only the list types the webinar's registration uses: phone-only takes
    // phones, Google-only (or older webinars without a method) takes emails.
    const method = webinar.registrationMethod ?? "google";
    const allowed =
      method === "either" ? ["email", "phone"] : [method === "phone" ? "phone" : "email"];
    if (!allowed.includes(type)) {
      throw new ApiError(
        type === "email"
          ? "This webinar uses phone registration, so it takes a phone number list"
          : "This webinar uses Google registration, so it takes an email list",
        400,
      );
    }

    // Parse values
    const parsedValues = parseValues(values, type);
    if (parsedValues.length === 0) {
      throw new ApiError(`No valid ${type}s found in the input`, 400);
    }
    if (parsedValues.length > MAX_IMPORT_ENTRIES) {
      throw new ApiError(`Add at most ${MAX_IMPORT_ENTRIES} entries at once`, 400);
    }

    // Add to allowlist
    const allowlistType = type === "email" ? AllowlistType.Email : AllowlistType.Phone;
    const addedCount = await WebinarAllowlistDao.addEntries(webinarId, allowlistType, parsedValues);

    // Get updated stats
    const stats = await WebinarAllowlistDao.getStats(webinarId);

    return ApiResponse.success({
      added: addedCount,
      parsed: parsedValues.length,
      duplicates: parsedValues.length - addedCount,
      stats,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to import allowlist");
  }
}

/**
 * DELETE /api/webinar/[webinarId]/allowlist
 * Clear allowlist entries. Host only.
 * Query params: type (optional) - clear only specific type
 */
async function clearAllowlistHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify user is the host
    if (!(await isWebinarAdminUser(webinar, user))) {
      throw new ApiError("Only the webinar host can manage the allowlist", 403);
    }

    // Check webinar hasn't ended
    if (webinar.status === StatusType.Ended) {
      throw new ApiError("Cannot modify allowlist for ended webinar", 400);
    }

    // Get type filter from query params
    const url = new URL(request.url);
    const typeParam = url.searchParams.get("type");

    const valueParam = url.searchParams.get("value");

    let deletedCount: number;
    if (valueParam && (typeParam === "email" || typeParam === "phone")) {
      // Remove one entry; phones are stored as 10 digits.
      const value = typeParam === "phone" ? normalizePhone(valueParam) : valueParam;
      const removed = await WebinarAllowlistDao.removeEntry(
        webinarId,
        typeParam === "email" ? AllowlistType.Email : AllowlistType.Phone,
        value,
      );
      if (!removed) throw new ApiError("That entry is not on the list", 404);
      deletedCount = 1;
    } else if (typeParam === "email") {
      deletedCount = await WebinarAllowlistDao.clearByType(webinarId, AllowlistType.Email);
    } else if (typeParam === "phone") {
      deletedCount = await WebinarAllowlistDao.clearByType(webinarId, AllowlistType.Phone);
    } else {
      deletedCount = await WebinarAllowlistDao.clearAll(webinarId);
    }

    // Get updated stats
    const stats = await WebinarAllowlistDao.getStats(webinarId);

    return ApiResponse.success({
      deleted: deletedCount,
      stats,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to clear allowlist");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getAllowlistHandler,
);

export const POST = runMiddlewares(
  [
    requestIdMiddleware,
    ipRateLimitMiddleware,
    userAuthMiddleware,
    validateBodyMiddleware(importAllowlistSchema),
  ],
  importAllowlistHandler,
);

export const DELETE = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  clearAllowlistHandler,
);
