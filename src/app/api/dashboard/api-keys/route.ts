import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { ApiClientService } from "@/server/services/auth/api-client";
import { IApiClient } from "@/server/types/auth.types";

/** Public shape of an API client — never includes the encrypted secret fields. */
function toPublicApiKey(client: IApiClient) {
  return {
    name: client.name,
    apiKey: client.apiKey,
    allowedDomains: client.allowedDomains,
    allowRecording: client.allowRecording,
    allowTranscription: client.allowTranscription,
    status: client.status,
    rateLimit: client.rateLimit,
    burstLimit: client.burstLimit,
    dailyLimit: client.dailyLimit,
    revoked: client.revoked,
    revokedAt: client.revokedAt ?? null,
    createdAt: client.createdAt,
  };
}

/**
 * GET /api/dashboard/api-keys
 * Lists the API keys created by the authenticated dashboard user.
 */
async function listApiKeysHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const clients = await ApiClientService.listClientsForUser(user._id.toString());
    return ApiResponse.success({ apiKeys: clients.map(toPublicApiKey) });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch API keys");
  }
}

/**
 * POST /api/dashboard/api-keys
 * Creates a new API key owned by the authenticated dashboard user.
 * Settings are fixed at creation time — keys cannot be edited afterwards,
 * only revoked or rotated.
 *
 * allowRecording/allowTranscription are deliberately NOT settable here:
 * they gate the unmetered /api/v1 session-creation paths (no coin/wallet
 * check, only rate limits), so a self-service grant would let any signed-in
 * user bypass the dashboard's coin-based billing for recording/transcription
 * infrastructure cost. Keys created through the dashboard always get both
 * set to false; granting them to a client is an operator-only action (e.g.
 * scripts/create-client.ts, or a direct update until an admin flow exists).
 *
 * Body: { name, allowedDomains?, rateLimit?, burstLimit?, dailyLimit? }
 */
async function createApiKeyHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      throw new ApiError("Unauthorized", 401);
    }

    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 100) {
      throw new ApiError("Name is required (max 100 characters)", 400);
    }

    const rawDomains = Array.isArray(body.allowedDomains) ? body.allowedDomains : [];
    const allowedDomains = rawDomains
      .filter((domain: unknown): domain is string => typeof domain === "string")
      .map((domain: string) => domain.trim().toLowerCase())
      .filter((domain: string) => domain.length > 0 && !/\s/.test(domain) && domain.length <= 253);
    if (allowedDomains.length > 20) {
      throw new ApiError("Too many allowed domains (max 20)", 400);
    }

    const toPositiveInt = (value: unknown): number | undefined => {
      if (value === undefined || value === null || value === "") return undefined;
      const num = Number(value);
      if (!Number.isFinite(num) || num <= 0) {
        throw new ApiError("Rate limits must be positive numbers", 400);
      }
      return Math.floor(num);
    };

    const rateLimit = toPositiveInt(body.rateLimit);
    const burstLimit = toPositiveInt(body.burstLimit);
    const dailyLimit = toPositiveInt(body.dailyLimit);

    const { client, plaintextSecret } = await ApiClientService.createApiClient({
      name,
      allowedDomains,
      creator: {
        id: user._id.toString(),
        name: user.name,
        avatarUrl: user.image,
      },
      // Never from client input — see the doc comment above.
      allowRecording: false,
      allowTranscription: false,
      rateLimit,
      burstLimit,
      dailyLimit,
    });

    return ApiResponse.success(
      { ...toPublicApiKey(client), clientSecret: plaintextSecret },
      "API key created successfully",
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to create API key");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  listApiKeysHandler,
);

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  createApiKeyHandler,
);
