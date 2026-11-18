"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Room, Participant, Track } from "livekit-client";
import { toast } from "sonner";
import {
  MicOff,
  Mic,
  UserPlus,
  UserMinus,
  Loader2,
  ShieldOff,
  Shield,
  MoreVertical,
  UserX,
} from "lucide-react";
import { useMeetingStore } from "@/store/useMeetingStore";
import { ParticipantRole } from "@/types/roles";
import {
  getParticipantRole,
  isCoHostOrAbove,
  isHostRole,
  canParticipantUseMicrophone,
} from "./participant-permissions";
import { requestParticipantUnmute } from "./unmute-requests";
import ConfirmModal from "./ConfirmModal";

interface MenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  danger?: boolean;
  onSelect: () => void;
}

const MENU_WIDTH = 200;

export default function ParticipantModerationControls({
  room,
  participant,
}: {
  room: Room;
  participant: Participant;
}) {
  const token = useMeetingStore((s) => s.token);
  const webinar = useMeetingStore((s) => s.meetDetails?.type === "webinar");
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<"cohost" | "remove" | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const open = menuPos !== null;

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || triggerRef.current?.contains(target)))
        return;
      setMenuPos(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuPos(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Flip the menu above the trigger when it would overflow the viewport.
  useLayoutEffect(() => {
    if (!open || !menuRef.current || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const height = menuRef.current.offsetHeight;
    if (rect.bottom + 4 + height > window.innerHeight - 8) {
      const top = Math.max(8, rect.top - 4 - height);
      if (top !== menuPos?.top) setMenuPos((p) => (p ? { ...p, top } : p));
    }
  }, [open, menuPos?.top]);

  if (
    participant.identity === room.localParticipant.identity ||
    !isCoHostOrAbove(room.localParticipant)
  )
    return null;

  const onPanel = getParticipantRole(participant) === ParticipantRole.PANELIST;
  const isCoHost = getParticipantRole(participant) === ParticipantRole.CO_HOST;
  const isLocalHost = isHostRole(room.localParticipant);
  const microphone = participant.getTrackPublication(Track.Source.Microphone);
  const muted = !participant.isMicrophoneEnabled;
  const hasMicPermission = canParticipantUseMicrophone(participant);
  const targetIsAdmin = isCoHostOrAbove(participant);
  const displayName = participant.name || participant.identity;

  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    try {
      await action();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Moderation action failed");
    } finally {
      setPending(false);
    }
  }

  // Only a signed room token reaches the browser. LiveKit validates its
  // admin grant; no API key/secret or server config is imported here.
  async function getRoomApi() {
    const host = process.env.NEXT_PUBLIC_LIVEKIT_URL?.replace(/^wss:/, "https:").replace(
      /^ws:/,
      "http:",
    );
    if (!host) throw new Error("LiveKit URL is unavailable");
    const { LiveKitAPI } = await import("livekit-server-sdk");
    return new LiveKitAPI({ host, token }).room;
  }

  async function postAccess(path: string, body: Record<string, unknown>, fallback: string) {
    const response = await fetch(
      `/api/server/${encodeURIComponent(room.name)}/participants/${path}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ identity: participant.identity, ...body }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || fallback);
  }

  async function mute() {
    if (!microphone?.trackSid) throw new Error("This participant has no published microphone");
    const api = await getRoomApi();
    await api.mutePublishedTrack(room.name, participant.identity, microphone.trackSid, true);
    toast.success("Microphone muted");
  }

  async function requestUnmute() {
    // Grant only microphone access before requesting consent. The backend
    // preserves the member's role and all role-specific media restrictions.
    if (!hasMicPermission) {
      await postAccess("microphone", {}, "Could not allow microphone access");
    }
    const result = await requestParticipantUnmute(room, participant.identity);
    if (result === "permission_required") {
      toast.info("Unmute request sent. Microphone permission is updating.");
    } else if (result === "already_unmuted") {
      toast.info("This member is already unmuted");
    } else {
      toast.success(
        result === "already_requested"
          ? "An unmute request is already pending"
          : "Unmute request sent",
      );
    }
  }

  async function revokeMicrophone() {
    if (!muted && microphone?.trackSid) {
      const api = await getRoomApi();
      await api.mutePublishedTrack(room.name, participant.identity, microphone.trackSid, true);
    }
    await postAccess("microphone", { revoke: true }, "Could not revoke microphone permission");
    toast.success("Microphone permission revoked");
  }

  async function changePanel() {
    await postAccess("panel", { onPanel: !onPanel }, "Panel change failed");
    toast.success(onPanel ? "Moved to audience" : "Added to panel");
  }

  async function changeCoHost() {
    await postAccess("cohost", { promote: !isCoHost }, "Co-host change failed");
    toast.success(isCoHost ? "Removed as co-host" : "Promoted to co-host");
  }

  async function removeFromMeeting() {
    const api = await getRoomApi();
    await api.removeParticipant(room.name, participant.identity);
    toast.success(`${displayName} was removed`);
  }

  const items: MenuItem[] = [];
  if (!muted) {
    items.push({
      key: "mute",
      label: "Mute",
      icon: <MicOff className="w-3.5 h-3.5" />,
      onSelect: () => void run(mute),
    });
  } else {
    items.push({
      key: "unmute",
      label: hasMicPermission ? "Ask to unmute" : "Allow to talk",
      icon: <Mic className="w-3.5 h-3.5" />,
      onSelect: () => void run(requestUnmute),
    });
  }
  if (webinar && hasMicPermission && !targetIsAdmin) {
    items.push({
      key: "revoke",
      label: "Revoke microphone",
      icon: <ShieldOff className="w-3.5 h-3.5" />,
      onSelect: () => void run(revokeMicrophone),
    });
  }
  if (webinar && !targetIsAdmin) {
    items.push({
      key: "panel",
      label: onPanel ? "Move to attendees" : "Promote to panelist",
      icon: onPanel ? <UserMinus className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />,
      onSelect: () => void run(changePanel),
    });
  }
  if (isLocalHost && !isHostRole(participant)) {
    items.push({
      key: "cohost",
      label: isCoHost ? "Remove co-host" : "Make co-host",
      icon: isCoHost ? <ShieldOff className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />,
      onSelect: () => setConfirm("cohost"),
    });
  }
  // Co-hosts may not remove other admins; only the host can remove a co-host.
  if (!isHostRole(participant) && (isLocalHost || !targetIsAdmin)) {
    items.push({
      key: "remove",
      label: "Remove from meeting",
      icon: <UserX className="w-3.5 h-3.5" />,
      danger: true,
      onSelect: () => setConfirm("remove"),
    });
  }

  if (items.length === 0) return null;

  function toggleMenu() {
    if (open) {
      setMenuPos(null);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuPos({
      top: rect.bottom + 4,
      left: Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)),
    });
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={pending}
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${displayName}`}
        className={`w-7 h-7 shrink-0 rounded-md flex items-center justify-center text-md-on-surface-variant hover:bg-md-surface-variant/60 hover:text-md-on-surface transition-colors disabled:opacity-50 ${
          open ? "bg-md-surface-variant/60 text-md-on-surface" : ""
        }`}
      >
        {pending ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <MoreVertical className="w-4 h-4" />
        )}
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
            className="fixed z-[90] py-1 rounded-xl bg-md-surface-container-high border border-md-outline-variant/40 shadow-xl animate-scale-in"
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  item.onSelect();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs text-left transition-colors ${
                  item.danger
                    ? "text-md-error hover:bg-md-error/10"
                    : "text-md-on-surface hover:bg-md-surface-variant/60"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}

      {confirm === "cohost" && (
        <ConfirmModal
          title={isCoHost ? "Remove Co-Host?" : "Make Co-Host?"}
          message={
            isCoHost
              ? `Are you sure you want to remove ${displayName} as co-host? They will lose all admin permissions.`
              : `This is a privileged action. ${displayName} will be able to mute participants, manage the meeting, and have full admin access. Are you sure?`
          }
          confirmText={isCoHost ? "Remove" : "Make Co-Host"}
          cancelText="Cancel"
          variant={isCoHost ? "danger" : "warning"}
          onConfirm={() => {
            setConfirm(null);
            void run(changeCoHost);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === "remove" && (
        <ConfirmModal
          title="Remove participant?"
          message={`${displayName} will be disconnected from this meeting.`}
          confirmText="Remove"
          cancelText="Cancel"
          variant="danger"
          onConfirm={() => {
            setConfirm(null);
            void run(removeFromMeeting);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}
