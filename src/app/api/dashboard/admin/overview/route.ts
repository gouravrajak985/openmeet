import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { requireAdminMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { getSessionOverviewCounts } from "@/server/services/meet/meet.services";

/**
 * GET /api/dashboard/admin/overview
 * Admin-only: live and total counts, separately for meetings and webinars.
 */
async function getOverviewHandler(_request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const counts = await getSessionOverviewCounts();
    return ApiResponse.success(counts);
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch overview");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, requireAdminMiddleware],
  getOverviewHandler,
);
