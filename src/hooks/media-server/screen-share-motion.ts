import type { LocalVideoTrack } from "livekit-client";

// Adaptive screen share, like Zoom and Google Meet do it without a toggle.
//
// "sharp" (default): slides, code, websites. 15 fps, and under CPU or network
// pressure the encoder lowers the frame rate and keeps the resolution, so text
// stays readable. A still screen costs almost no bandwidth.
//
// "motion": a video is playing. 30 fps, and under pressure the encoder may
// lower both resolution and frame rate so playback stays smooth.
//
// The bitrate cap is the same in both modes, so bandwidth never goes above
// today's limit. Viewers on slow networks still get the lower simulcast layer
// from the SFU, as before.
//
// Detection: about twice a second a 160x90 grey copy of the shared screen is
// compared with the previous one. A video keeps a large part of the screen
// changing; typing, cursor moves and a slide change do not last long enough.

export type ScreenShareMode = "sharp" | "motion";

const SAMPLE_MS = 500;
const W = 160;
const H = 90;
const PIXEL_DELTA = 20; // grey level difference that counts as "changed"
const MOVING_RATIO = 0.06; // share of the screen that must change in a sample
const ENTER_MOTION_MS = 3000; // moving this long -> motion mode
const LEAVE_MOTION_MS = 8000; // still this long -> back to sharp mode

const SHARP_FPS = 15;
const MOTION_FPS = 30;

export async function applyScreenShareMode(track: LocalVideoTrack, mode: ScreenShareMode) {
  const mst = track.mediaStreamTrack;
  if ("contentHint" in mst) mst.contentHint = mode === "motion" ? "motion" : "detail";
  await track.setDegradationPreference(mode === "motion" ? "balanced" : "maintain-resolution");
  const sender = track.sender;
  if (!sender) return;
  const params = sender.getParameters();
  if (!params.encodings?.length) return;
  // Only the top layer changes. The lower layer (slow-network viewers) stays at
  // its published frame rate.
  const top = params.encodings.reduce((best, e) =>
    (e.scaleResolutionDownBy ?? 1) < (best.scaleResolutionDownBy ?? 1) ? e : best,
  );
  top.maxFramerate = mode === "motion" ? MOTION_FPS : SHARP_FPS;
  await sender.setParameters(params);
}

type FrameSource = { next(): Promise<CanvasImageSource | null>; release(): void; stop(): void };

// Reads frames from a clone of the track so the published track is untouched.
// MediaStreamTrackProcessor (Chrome/Edge) keeps working while the meeting tab
// is in the background; other browsers fall back to a hidden video element.
function openFrameSource(track: MediaStreamTrack): FrameSource {
  const clone = track.clone();
  type Processor = { readable: ReadableStream<VideoFrame> };
  const Ctor = (
    globalThis as unknown as {
      MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => Processor;
    }
  ).MediaStreamTrackProcessor;
  if (Ctor) {
    const reader = new Ctor({ track: clone }).readable.getReader();
    let last: VideoFrame | null = null;
    return {
      async next() {
        const { value, done } = await reader.read();
        if (done || !value) return null;
        last = value;
        return value;
      },
      release() {
        last?.close();
        last = null;
      },
      stop() {
        last?.close();
        void reader.cancel().catch(() => {});
        clone.stop();
      },
    };
  }
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([clone]);
  void video.play().catch(() => {});
  let stopped = false;
  return {
    async next() {
      await new Promise((r) => setTimeout(r, SAMPLE_MS));
      return stopped ? null : video;
    },
    release() {},
    stop() {
      stopped = true;
      video.srcObject = null;
      clone.stop();
    },
  };
}

/** Watches the shared screen and switches between sharp and motion mode. Returns a stop function. */
export function watchScreenShareMotion(
  track: LocalVideoTrack,
  onModeChange?: (mode: ScreenShareMode) => void,
): () => void {
  if (typeof document === "undefined") return () => {};
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return () => {};

  const source = openFrameSource(track.mediaStreamTrack);
  let prev: Uint8Array | null = null;
  let mode: ScreenShareMode = "sharp";
  let lastSampleAt = 0;
  let movingSince: number | null = null;
  let lastMovingAt = 0;
  let stopped = false;

  const setMode = (next: ScreenShareMode) => {
    if (next === mode) return;
    mode = next;
    void applyScreenShareMode(track, next).catch(() => {});
    onModeChange?.(next);
  };

  const sample = (img: CanvasImageSource, now: number) => {
    ctx.drawImage(img, 0, 0, W, H);
    const rgba = ctx.getImageData(0, 0, W, H).data;
    const grey = new Uint8Array(W * H);
    let changed = 0;
    for (let i = 0, p = 0; p < grey.length; i += 4, p++) {
      grey[p] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
      if (prev && Math.abs(grey[p] - prev[p]) > PIXEL_DELTA) changed++;
    }
    const moving = !!prev && changed / grey.length >= MOVING_RATIO;
    // A gap between samples means the screen sent no frames, i.e. it was still.
    const continuous = now - lastSampleAt <= SAMPLE_MS * 2.5;
    prev = grey;
    lastSampleAt = now;

    if (moving && continuous) {
      movingSince ??= now;
      lastMovingAt = now;
      if (now - movingSince >= ENTER_MOTION_MS) setMode("motion");
    } else {
      movingSince = moving ? now : null;
      if (moving) lastMovingAt = now;
    }
    if (mode === "motion" && now - lastMovingAt >= LEAVE_MOTION_MS) setMode("sharp");
  };

  // Screen capture sends no frames while nothing changes, so a timer also
  // checks for "still long enough" to return to sharp mode.
  const idleTimer = setInterval(() => {
    if (mode === "motion" && performance.now() - lastMovingAt >= LEAVE_MOTION_MS) setMode("sharp");
  }, 1000);

  void (async () => {
    while (!stopped) {
      const img = await source.next().catch(() => null);
      if (!img) break;
      const now = performance.now();
      try {
        if (now - lastSampleAt >= SAMPLE_MS) sample(img, now);
      } catch {
        // drawImage can fail for a frame that is being torn down; skip it
      } finally {
        source.release();
      }
    }
  })();

  return () => {
    stopped = true;
    clearInterval(idleTimer);
    source.stop();
  };
}
