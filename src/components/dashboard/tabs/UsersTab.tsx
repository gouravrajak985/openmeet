"use client";

import { useCallback, useEffect, useState } from "react";
import { Users as UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/dashboard-format";
import { ConfirmDialog, EmptyState, ListSkeleton, PageHeader } from "@/components/dashboard/ui";

type Role = "user" | "client" | "admin";

interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  image?: string;
  role: Role;
  coins: number;
  createdAt: string;
}

const roleStyle: Record<Role, string> = {
  admin: "bg-md-tertiary/15 text-md-tertiary",
  client: "bg-md-primary/15 text-md-primary",
  user: "bg-md-surface-container-highest text-md-on-surface-variant",
};

const roleLabel: Record<Role, string> = {
  admin: "Admin",
  client: "Client",
  user: "No access",
};

export default function UsersTab({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingChange, setPendingChange] = useState<{
    userId: string;
    name: string;
    fromRole: Role;
    toRole: Role;
  } | null>(null);
  const [isActing, setIsActing] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/admin/users");
      const data = await res.json();
      if (data.success && data.data?.users) {
        setUsers(data.data.users);
      }
    } catch (error) {
      console.error("Failed to fetch users:", error);
      toast.error("Couldn't load users. Refresh the page to try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchUsers();
  }, [fetchUsers]);

  const confirmChange = async () => {
    if (!pendingChange) return;
    setIsActing(true);
    try {
      const res = await fetch(`/api/dashboard/admin/users/${pendingChange.userId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: pendingChange.toRole }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Couldn't update role");
      }
      toast.success(
        `${pendingChange.name} is now ${roleLabel[pendingChange.toRole].toLowerCase()}`,
      );
      setPendingChange(null);
      fetchUsers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update role");
    } finally {
      setIsActing(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Users"
        description="Promote or demote accounts. New sign-ups start with no dashboard access until you promote them."
      />

      {isLoading ? (
        <ListSkeleton />
      ) : users.length === 0 ? (
        <EmptyState
          icon={UsersIcon}
          title="No users yet"
          description="Accounts will show up here once someone signs in."
        />
      ) : (
        <ul className="rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
          {users.map((u) => {
            const isSelf = u.id === currentUserId;
            return (
              <li
                key={u.id}
                className="flex items-center gap-3 sm:gap-4 px-4 py-3.5 border-b border-md-outline-variant last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-md-on-surface truncate">{u.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${roleStyle[u.role]}`}
                    >
                      {roleLabel[u.role]}
                    </span>
                    {isSelf && <span className="text-xs text-md-on-surface-variant">(you)</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-md-on-surface-variant truncate">
                    {u.email} · {u.coins} coin{u.coins === 1 ? "" : "s"} · Joined{" "}
                    {formatDateTime(u.createdAt)}
                  </p>
                </div>

                <div className="shrink-0">
                  <select
                    value={u.role}
                    disabled={isSelf}
                    onChange={(e) => {
                      const toRole = e.target.value as Role;
                      if (toRole === u.role) return;
                      setPendingChange({ userId: u.id, name: u.name, fromRole: u.role, toRole });
                    }}
                    aria-label={`Role for ${u.name}`}
                    title={isSelf ? "You can't change your own role" : undefined}
                    className="px-3 py-1.5 rounded-full bg-md-surface-container-low border border-md-outline-variant text-sm text-md-on-surface disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:border-md-primary"
                  >
                    <option value="user">No access</option>
                    <option value="client">Client</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={pendingChange !== null}
        title={`Change ${pendingChange?.name ?? "this user"}'s role?`}
        description={
          pendingChange
            ? `${pendingChange.name} will go from "${roleLabel[pendingChange.fromRole]}" to "${roleLabel[pendingChange.toRole]}". ${
                pendingChange.toRole === "user"
                  ? "They'll lose dashboard access immediately."
                  : pendingChange.toRole === "admin"
                    ? "They'll get full oversight of every user's sessions and recordings."
                    : "They'll get dashboard access to create meetings, webinars and API keys."
              }`
            : ""
        }
        confirmLabel="Confirm"
        isPending={isActing}
        onConfirm={confirmChange}
        onCancel={() => setPendingChange(null)}
        tone={pendingChange?.toRole === "user" ? "danger" : "default"}
      />
    </div>
  );
}
