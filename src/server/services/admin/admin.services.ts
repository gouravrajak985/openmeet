import { ApiError } from "@/server/utils/api-helper";
import { dbConnect } from "@/server/utils/db-connect";
import User, { UserRole } from "@/server/models/user-model";

export interface IAdminUserListItem {
  id: string;
  name: string;
  email: string;
  image?: string;
  role: UserRole;
  coins: number;
  createdAt: Date;
}

/** Every account, newest first — the role-management screen's data source. */
export async function listAllUsers(): Promise<IAdminUserListItem[]> {
  await dbConnect();
  const users = await User.find({}).sort({ createdAt: -1 }).lean();
  return users.map((u) => ({
    id: String(u._id),
    name: u.name,
    email: u.email,
    image: u.image,
    role: u.role ?? "user",
    coins: u.wallet?.coins ?? 0,
    createdAt: u.createdAt,
  }));
}

/**
 * Sets a user's role. An admin may not change their own role here — that
 * would risk accidentally locking themselves out with no one left to
 * promote them back.
 */
export async function setUserRole(
  targetUserId: string,
  role: UserRole,
  actingAdminId: string,
): Promise<IAdminUserListItem> {
  await dbConnect();
  if (targetUserId === actingAdminId) {
    throw new ApiError("You can't change your own role", 400);
  }
  const updated = await User.findByIdAndUpdate(targetUserId, { $set: { role } }, { new: true });
  if (!updated) {
    throw new ApiError("User not found", 404);
  }
  return {
    id: String(updated._id),
    name: updated.name,
    email: updated.email,
    image: updated.image,
    role: updated.role ?? "user",
    coins: updated.wallet?.coins ?? 0,
    createdAt: updated.createdAt,
  };
}
