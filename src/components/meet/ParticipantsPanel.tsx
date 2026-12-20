"use client";

import React, { useMemo, useState } from "react";
import ParticipantModerationControls from "./ParticipantModerationControls";
import WebinarRequestsSection from "./WebinarRequestsSection";
import {
  X,
  Users,
  MicOff,
  Mic,
  VideoOff,
  SignalLow,
  Hand,
  Crown,
  Shield,
  Search,
  ChevronDown,
} from "lucide-react";
import { Room, Participant } from "livekit-client";
import { useParticipants } from "@/hooks/media-server/useParticipants";
import { useConnectionQuality } from "@/hooks/media-server/useConnectionQuality";
import { useMeetingStore } from "@/store/useMeetingStore";
import { ParticipantRole } from "@/types/roles";
import { getParticipantRole, isCoHostOrAbove, isHostRole } from "./participant-permissions";
import { getAvatarUrl } from "@/lib/avatar";
import WaitingRoomSection from "./WaitingRoomSection";
import type { WaitingRoomState } from "@/hooks/media-server/useWaitingRoom";

interface ParticipantsPanelProps {
  room: Room;
  /** Meetings, for hosts and co-hosts: the lock and the people waiting to be let in. */
  waitingRoom?: WaitingRoomState;
  onClose: () => void;
  isFullScreen?: boolean;
}

type GroupKey = "hosts" | "panelists" | "attendees";

export default function ParticipantsPanel({
  room,
  waitingRoom,
  onClose,
  isFullScreen = false,
}: ParticipantsPanelProps) {
  const { localParticipant, remoteParticipants } = useParticipants(room);
  const qualities = useConnectionQuality(room);
  const raisedHands = useMeetingStore((state) => state.raisedHands);
  const meetDetails = useMeetingStore((state) => state.meetDetails);
  const raisedHandsSet = useMemo(() => new Set(raisedHands), [raisedHands]);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<GroupKey, boolean>>({
    hosts: false,
    panelists: false,
    attendees: false,
  });

  const isWebinar = meetDetails?.type === "webinar";
  // Meetings show everyone the list (moderation stays host/co-host only); webinar audiences stay private.
  if (isWebinar && !isCoHostOrAbove(localParticipant)) return null;

  const showRequests =
    isWebinar && meetDetails?.joinType === "registered" && isCoHostOrAbove(localParticipant);

  const allParticipants = [...(localParticipant ? [localParticipant] : []), ...remoteParticipants];
  const query = searchQuery.toLowerCase().trim();
  const filtered = query
    ? allParticipants.filter((p) => (p.name || p.identity || "").toLowerCase().includes(query))
    : allParticipants;

  // Raised hands first, then you, then alphabetical.
  const sortParticipants = (list: Participant[]) =>
    [...list].sort((a, b) => {
      const handDiff =
        Number(raisedHandsSet.has(b.identity)) - Number(raisedHandsSet.has(a.identity));
      if (handDiff) return handDiff;
      const localDiff =
        Number(b.identity === room.localParticipant.identity) -
        Number(a.identity === room.localParticipant.identity);
      if (localDiff) return localDiff;
      return (a.name || a.identity).localeCompare(b.name || b.identity);
    });

  const hosts = sortParticipants(filtered.filter((p) => isCoHostOrAbove(p))).sort(
    (a, b) => Number(isHostRole(b)) - Number(isHostRole(a)),
  );
  const panelists = isWebinar
    ? sortParticipants(filtered.filter((p) => getParticipantRole(p) === ParticipantRole.PANELIST))
    : [];
  const attendees = sortParticipants(
    filtered.filter(
      (p) =>
        !isCoHostOrAbove(p) && !(isWebinar && getParticipantRole(p) === ParticipantRole.PANELIST),
    ),
  );

  const groups: { key: GroupKey; label: string; members: Participant[] }[] = [
    { key: "hosts", label: "Host & co-hosts", members: hosts },
    ...(isWebinar ? [{ key: "panelists" as const, label: "Panelists", members: panelists }] : []),
    { key: "attendees", label: isWebinar ? "Attendees" : "Participants", members: attendees },
  ];

  const renderRow = (p: Participant) => {
    const isLocal = p.identity === room.localParticipant.identity;
    const isMuted = !p.isMicrophoneEnabled;
    const isCamOff = !p.isCameraEnabled;
    const hasHandRaised = raisedHandsSet.has(p.identity);
    const quality = qualities[p.identity] || p.connectionQuality;
    const isPoor = quality === "poor";
    const host = isHostRole(p);
    const coHost = !host && isCoHostOrAbove(p);

    return (
      <div
        key={p.identity}
        className={`group flex items-center gap-2.5 px-2 py-1.5 rounded-lg transition-colors ${
          hasHandRaised ? "bg-md-primary/5" : "hover:bg-md-surface-variant/40"
        }`}
      >
        <div className="relative flex-shrink-0">
          <img
            src={getAvatarUrl(p.name, p.identity)}
            alt=""
            className={`w-7 h-7 rounded-full ${isLocal ? "ring-2 ring-md-primary" : ""}`}
          />
          {hasHandRaised && (
            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-md-primary flex items-center justify-center">
              <Hand className="w-2 h-2 text-md-on-primary" />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 flex items-center gap-1">
          <span className="text-[13px] text-md-on-surface truncate">{p.name || p.identity}</span>
          {isLocal && (
            <span className="flex-shrink-0 text-[10px] text-md-on-surface-variant">(You)</span>
          )}
          {host && <Crown className="w-3 h-3 flex-shrink-0 text-yellow-500" aria-label="Host" />}
          {coHost && (
            <Shield className="w-3 h-3 flex-shrink-0 text-md-primary" aria-label="Co-host" />
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0 text-md-on-surface-variant">
          {isPoor && (
            <SignalLow className="w-3.5 h-3.5 text-md-error" aria-label="Poor connection" />
          )}
          {isCamOff && <VideoOff className="w-3.5 h-3.5 text-md-error" aria-label="Camera off" />}
          {isMuted ? (
            <MicOff className="w-3.5 h-3.5 text-md-error" aria-label="Muted" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-md-tertiary" aria-label="Unmuted" />
          )}
        </div>

        {isLocal ? (
          <span className="w-7 flex-shrink-0" />
        ) : (
          <ParticipantModerationControls room={room} participant={p} />
        )}
      </div>
    );
  };

  return (
    <div
      className={`${isFullScreen ? "w-full rounded-none" : "w-80 rounded-2xl"} h-full bg-md-surface-container-low border border-md-outline-variant/30 flex flex-col overflow-hidden relative z-20`}
    >
      {/* Header */}
      <div className="flex-shrink-0 px-4 py-3.5 border-b border-md-outline-variant/30 bg-md-surface-container/50">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-md-primary/10 flex items-center justify-center">
              <Users className="w-4 h-4 text-md-primary" />
            </div>
            <div>
              <h4 className="font-semibold text-md-on-surface text-sm">Participants</h4>
              <p className="text-[10px] text-md-on-surface-variant">
                {allParticipants.length} in this {isWebinar ? "webinar" : "meeting"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center hover:bg-md-surface-variant/50 rounded-lg text-md-on-surface-variant hover:text-md-on-surface transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-md-on-surface-variant" />
          <input
            type="text"
            placeholder="Search participants..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-2 text-xs bg-md-surface-container border border-md-outline-variant/30 rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/60 focus:outline-none focus:border-md-primary/50 focus:ring-1 focus:ring-md-primary/20 transition-colors"
          />
        </div>
      </div>

      {/* Grouped list */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-2 scrollbar-hidden">
        {waitingRoom?.enabled && <WaitingRoomSection waitingRoom={waitingRoom} />}

        {showRequests && meetDetails && (
          <WebinarRequestsSection webinarId={meetDetails.roomId} searchQuery={searchQuery} />
        )}

        {query && filtered.length === 0 && (
          <div className="text-center py-6 text-md-on-surface-variant text-xs">
            No participants found matching &ldquo;{searchQuery}&rdquo;
          </div>
        )}

        {groups.map(({ key, label, members }) => {
          if (members.length === 0 && (query || key !== "attendees")) return null;
          const isCollapsed = collapsed[key];
          return (
            <section key={key}>
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-md-on-surface-variant hover:text-md-on-surface"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                />
                {label}
                <span className="ml-auto min-w-5 px-1.5 rounded-full text-[10px] leading-5 text-center bg-md-surface-variant text-md-on-surface-variant">
                  {members.length}
                </span>
              </button>
              {!isCollapsed && (
                <div className="mt-0.5">
                  {members.length === 0 ? (
                    <p className="px-2 py-2 text-[11px] text-md-on-surface-variant">
                      No one here yet
                    </p>
                  ) : (
                    members.map(renderRow)
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
