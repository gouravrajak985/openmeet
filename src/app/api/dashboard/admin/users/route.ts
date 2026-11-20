import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { requireAdminMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { listAllUsers } from "@/server/services/admin/admin.services";

/**
 * GET /api/dashboard/admin/users
 * Admin-only: every account with its current role, for the role-management screen.
 */
async function listUsersHandler(_request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const users = await listAllUsers();
    return ApiResponse.success({ users });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch users");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, requireAdminMiddleware],
  listUsersHandler,
);
