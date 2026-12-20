"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Track, type Participant } from "livekit-client";
import { Mic, MicOff, PhoneOff, Video as VideoIcon, VideoOff } from "lucide-react";
import { getAvatarUrl } from "@/lib/avatar";
import {
  currentPipWindow,
  onAutoPictureInPicture,
  openPipWindow,
  pipSupported,
} from "@/lib/meet/document-pip";

// The call in a small always-on-top window (Chrome's Document Picture-in-Picture), for when the person
// switches to another tab: the meeting ID, the screen share and/or the people, and mic, camera and leave.
// Video is attached to <video> elements inside that window; LiveKit counts those as visible, so it keeps
// sending video even though the meeting tab itself is in the background.

const PIP_WIDTH = 420;
const PIP_HEIGHT = 560;

export function useMeetingPip(enabled: boolean) {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const opening = useRef(false);
  const supported = pipSupported();

  const open = useCallback(async () => {
    if (!enabled || opening.current || currentPipWindow()) return;
    opening.current = true;
    try {
      const win = await openPipWindow(PIP_WIDTH, PIP_HEIGHT);
      win.addEventListener("pagehide", () => setPipWindow(null), { once: true });
      setPipWindow(win);
    } catch {
      // Not allowed right now (no click or tab switch behind it), or not supported: nothing to show.
    } finally {
      opening.current = false;
    }
  }, [enabled]);

  const close = useCallback(() => {
    currentPipWindow()?.close();
    setPipWindow(null);
  }, []);

  // Switching tabs during the call opens it (Chrome asks the page through Media Session).
  useEffect(() => {
    if (!enabled) return;
    return onAutoPictureInPicture(() => void open());
  }, [enabled, open]);

  // Back on the meeting tab: the small window isn't needed.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") close();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [close]);

  // Leaving the call (or this page going away) closes it.
  useEffect(() => close, [close]);

  return { supported, pipWindow, open, close };
}

export interface PipShare {
  participant: Participant;
  track: Track | null;
}

// The screen share on stage: someone else's first, else your own (the presenter sees what they're
// sharing too).
export function findPipShare(people: Participant[], localIdentity: string): PipShare | null {
  const shareOf = (participant: Participant): PipShare | null => {
    const pub = Array.from(participant.videoTrackPublications.values()).find(
      (p) => p.source === Track.Source.ScreenShare && p.track,
    );
    return pub?.track ? { participant, track: pub.track } : null;
  };
  const others = people.filter((p) => p.identity !== localIdentity);
  for (const participant of others) {
    const share = shareOf(participant);
    if (share) return share;
  }
  const self = people.find((p) => p.identity === localIdentity);
  return self ? shareOf(self) : null;
}

// Who gets a tile. Beside a screen share there are 2 slots and only people on camera get one (nobody on
// camera: the share alone); without a share, a 2×2 grid of everyone. You always keep your own tile. When
// more people are in the call than there are slots, the last slot becomes "+N more".
export function pickPipPeople(
  people: Participant[],
  {
    activeSpeakerId,
    localIdentity,
    withShare,
    cameraOnly,
  }: {
    activeSpeakerId: string | null;
    localIdentity: string;
    withShare: boolean;
    cameraOnly: boolean;
  },
): { tiles: Participant[]; more: Participant[] } {
  const slots = withShare ? 2 : 4;
  const rank = (p: Participant) =>
    (p.identity === activeSpeakerId ? 0 : 2) + (p.isCameraEnabled ? 0 : 1);
  const self = people.find((p) => p.identity === localIdentity) ?? null;
  const others = people
    .filter((p) => p.identity !== localIdentity)
    .sort((a, b) => rank(a) - rank(b));
  const eligible = (p: Participant) => !(withShare || cameraOnly) || p.isCameraEnabled;
  const selfTile = self && eligible(self) ? [self] : [];
  const pool = others.filter(eligible);
  // Everything fits: no "+N" tile.
  if (people.length <= slots) return { tiles: [...pool, ...selfTile], more: [] };
  // One slot goes to "+N more" (when there's anyone to put in it).
  const shownOthers = pool.slice(0, Math.max(slots - 1 - selfTile.length, 0));
  const tiles = [...shownOthers, ...selfTile];
  const shown = new Set(tiles.map((p) => p.identity));
  return { tiles, more: tiles.length > 0 ? people.filter((p) => !shown.has(p.identity)) : [] };
}

// The last slot when more people are in the call than fit: a few of their faces and how many.
function PipMoreTile({ people }: { people: Participant[] }) {
  return (
    <div className="flex min-h-0 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-md-surface-container-high ring-1 ring-md-outline-variant/40">
      <span className="flex -space-x-2">
        {people.slice(0, 3).map((p) => (
          <img
            key={p.identity}
            src={getAvatarUrl(p.name, p.identity)}
            alt=""
            className="h-7 w-7 rounded-full ring-2 ring-md-surface-container-high"
          />
        ))}
      </span>
      <span className="text-sm font-semibold">+{people.length} more</span>
    </div>
  );
}

function AttachedVideo({
  track,
  mirror = false,
  fit = "cover",
}: {
  track: Track;
  mirror?: boolean;
  fit?: "cover" | "contain";
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"} ${mirror ? "-scale-x-100" : ""}`}
    />
  );
}

function PipTile({
  participant,
  isLocal,
  speaking,
}: {
  participant: Participant;
  isLocal: boolean;
  speaking: boolean;
}) {
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const track = participant.isCameraEnabled && camera?.track ? camera.track : null;
  const name = isLocal ? "You" : participant.name || participant.identity;
  return (
    <div
      className={`relative min-h-0 overflow-hidden rounded-xl bg-md-surface-container-high ${speaking ? "ring-2 ring-md-primary" : "ring-1 ring-md-outline-variant/40"}`}
    >
      {track ? (
        <AttachedVideo track={track} mirror={isLocal} />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <img
            src={getAvatarUrl(participant.name, participant.identity)}
            alt=""
            className="h-1/2 max-h-16 w-auto rounded-full"
          />
        </div>
      )}
      <div className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
        {!participant.isMicrophoneEnabled && (
          <MicOff className="h-3 w-3 flex-none text-red-300" aria-label="Muted" />
        )}
        <span className="truncate">{name}</span>
      </div>
    </div>
  );
}

function PipScreen({ share, isLocal }: { share: PipShare; isLocal: boolean }) {
  const name = share.participant.name || share.participant.identity;
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-black ring-1 ring-md-outline-variant/40">
      {share.track ? (
        <AttachedVideo track={share.track} fit="contain" />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-white/70">
          Screen share
        </div>
      )}
      <div className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
        {isLocal ? "You're presenting" : `${name} is presenting`}
      </div>
    </div>
  );
}

export interface PipViewProps {
  title: string | null;
  roomId: string;
  people: Participant[];
  localIdentity: string;
  activeSpeakerId: string | null;
  share: PipShare | null;
  cameraOnly: boolean;
  showMedia: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  canUseMicrophone: boolean;
  canUseCamera: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onLeave: () => void;
}

// The window's content, following the agreed sketch: the meeting ID on top; a screen share with up to two
// camera tiles under it, or a 2×2 grid of people without a share, or the share alone when nobody is on
// camera; mic, camera and leave at the bottom. It fills whatever size the person drags the window to.
export function PipView(props: PipViewProps) {
  const { title, roomId, share, people, localIdentity, activeSpeakerId } = props;
  const { tiles, more } = pickPipPeople(people, {
    activeSpeakerId,
    localIdentity,
    withShare: !!share,
    cameraOnly: props.cameraOnly,
  });
  const count = tiles.length + (more.length > 0 ? 1 : 0);
  const btn =
    "flex h-11 w-11 items-center justify-center rounded-full border transition-colors disabled:pointer-events-none disabled:opacity-30";
  return (
    <div className="flex h-dvh w-full flex-col gap-2 bg-md-surface p-2.5 text-md-on-surface">
      <header className="flex-none truncate rounded-xl bg-md-surface-container-high px-3 py-2 text-center text-sm">
        {title && <span className="font-semibold">{title} · </span>}
        <span className="font-mono text-md-on-surface-variant">{roomId}</span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2">
        {share && (
          <PipScreen share={share} isLocal={share.participant.identity === localIdentity} />
        )}
        {tiles.length > 0 && (
          <div
            className={
              share
                ? "grid h-[28%] min-h-[72px] flex-none grid-cols-2 gap-2"
                : `grid min-h-0 flex-1 gap-2 ${count === 1 ? "grid-cols-1" : "grid-cols-2"} ${count > 2 ? "grid-rows-2" : ""}`
            }
          >
            {tiles.map((p) => (
              <PipTile
                key={p.identity}
                participant={p}
                isLocal={p.identity === localIdentity}
                speaking={p.identity === activeSpeakerId}
              />
            ))}
            {more.length > 0 && <PipMoreTile people={more} />}
          </div>
        )}
        {!share && tiles.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-xl bg-md-surface-container-high text-sm text-md-on-surface-variant">
            Waiting for others to join
          </div>
        )}
      </main>

      <footer className="flex flex-none items-center justify-center gap-3 rounded-xl bg-md-surface-container-high px-3 py-2">
        {props.showMedia && (
          <>
            <button
              type="button"
              onClick={props.onToggleMic}
              disabled={!props.canUseMicrophone}
              className={`${btn} ${props.audioEnabled ? "border-transparent text-md-on-surface-variant hover:bg-md-surface-container-highest" : "border-md-error/40 bg-md-error-container text-md-on-error-container"}`}
              aria-label={props.audioEnabled ? "Mute microphone" : "Unmute microphone"}
              title={props.audioEnabled ? "Mute microphone" : "Unmute microphone"}
            >
              {props.audioEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={props.onToggleCamera}
              disabled={!props.canUseCamera}
              className={`${btn} ${props.videoEnabled ? "border-transparent text-md-on-surface-variant hover:bg-md-surface-container-highest" : "border-md-error/40 bg-md-error-container text-md-on-error-container"}`}
              aria-label={props.videoEnabled ? "Turn camera off" : "Turn camera on"}
              title={props.videoEnabled ? "Turn camera off" : "Turn camera on"}
            >
              {props.videoEnabled ? (
                <VideoIcon className="h-5 w-5" />
              ) : (
                <VideoOff className="h-5 w-5" />
              )}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={props.onLeave}
          className="flex h-11 items-center gap-2 rounded-full bg-md-error px-4 text-sm font-semibold text-md-on-error hover:bg-md-error/90"
          aria-label="Leave"
          title="Leave"
        >
          <PhoneOff className="h-5 w-5" />
          Leave
        </button>
      </footer>
    </div>
  );
}

// Renders the view into the picture-in-picture window while it's open.
export function MeetingPipPortal({
  pipWindow,
  ...props
}: PipViewProps & { pipWindow: Window | null }) {
  if (!pipWindow) return null;
  return createPortal(<PipView {...props} />, pipWindow.document.body);
}
