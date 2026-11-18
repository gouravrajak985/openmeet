/**
 * Unlocks remote audio playback on iOS.
 *
 * iOS (every browser there is WebKit, including Chrome) only lets a page start
 * audio during a user gesture, and keeps blocking <audio> elements of a page
 * that is not itself capturing audio. livekit-client works around this in
 * `room.startAudio()` by playing a silent element with the id below, but that
 * only helps if it runs during a tap. SheryMeet creates the Room after the
 * Join tap (once the token arrives), so the SDK's own attempt comes too late
 * for viewers who never publish a microphone: they see video but hear nothing.
 *
 * Calling this synchronously from the Join click/submit handler starts the
 * same silent element while the gesture is still valid. `room.startAudio()`
 * later finds it by id and reuses it. Harmless (no-op) on other platforms.
 */

// Must match the id livekit-client's Room.startAudio() looks up and reuses.
const LIVEKIT_DUMMY_AUDIO_ID = "livekit-dummy-audio-el";

let audioContext: AudioContext | null = null;

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function silentStream(ctx: AudioContext): MediaStream {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const destination = ctx.createMediaStreamDestination();
  oscillator.connect(gain).connect(destination);
  oscillator.start();
  return destination.stream;
}

/** Call synchronously inside a user gesture (click / submit) before joining. */
export function primeAudioPlayback(): void {
  if (typeof window === "undefined" || !isIOS()) return;
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audioContext ??= new Ctx();
    void audioContext.resume();

    let el = document.getElementById(LIVEKIT_DUMMY_AUDIO_ID) as HTMLAudioElement | null;
    if (!el) {
      el = document.createElement("audio");
      el.id = LIVEKIT_DUMMY_AUDIO_ID;
      el.autoplay = true;
      el.hidden = true;
      el.setAttribute("playsinline", "");
      const stream = silentStream(audioContext);
      el.srcObject = stream;
      // Same as livekit-client: drop the stream while hidden so iOS does not
      // show lock-screen media controls for the silent element.
      document.addEventListener("visibilitychange", () => {
        if (!el) return;
        el.srcObject = document.hidden ? null : stream;
        if (!document.hidden) void el.play().catch(() => {});
      });
      document.body.append(el);
    }
    void el.play().catch(() => {
      // Still blocked; AudioPlaybackPrompt lets the user unlock it with a tap.
    });
  } catch {
    // Never block joining because of audio priming.
  }
}
