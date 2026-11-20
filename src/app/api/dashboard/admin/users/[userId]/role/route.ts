import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { requireAdminMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { setUserRole } from "@/server/services/admin/admin.services";

const VALID_ROLES = ["user", "client", "admin"] as const;

function getUserIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/admin/users/[userId]/role — userId is second-to-last
  return segments[segments.length - 2] || null;
}

/**
 * PATCH /api/dashboard/admin/users/[userId]/role
 * Admin-only: sets any other user's role. Body: { role: "user"|"client"|"admin" }
 */
async function setRoleHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const admin = request.user;
    if (!admin) {
      throw new ApiError("Unauthorized", 401);
    }

    const targetUserId = getUserIdFromPath(request);
    if (!targetUserId) {
      throw new ApiError("User ID is required", 400);
    }

    const body = await request.json().catch(() => ({}));
    const role = body.role;
    if (!VALID_ROLES.includes(role)) {
      throw new ApiError("Role must be one of: user, client, admin", 400);
    }

    const updated = await setUserRole(targetUserId, role, admin._id.toString());
    return ApiResponse.success({ user: updated }, "Role updated");
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to update role");
  }
}

export const PATCH = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, requireAdminMiddleware],
  setRoleHandler,
);
