// Webinar layouts, removed timers, exit pages after leaving, and the
// SheryMeet dark theme.
//
// Run: node --import tsx --test tests/meeting-ui.test.mjs
import "./helpers/setup.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DisconnectReason } from "livekit-client";

const { effectiveLayoutMode, WEBINAR_LAYOUT_MODES } =
  await import("../src/components/meet/layout/types.ts");
const { calculateLayout } = await import("../src/components/meet/layout/layoutEngine.ts");
const { useMeetingStore } = await import("../src/store/useMeetingStore.ts");
const { exitReasonFor } = await import("../src/hooks/media-server/useRoomConnection.ts");
// tsx loads .tsx components through CommonJS, so they see the CommonJS copy
// of the store; set UI state on that copy.
const { useMeetingStore: componentStore } = createRequire(import.meta.url)(
  "../src/store/useMeetingStore.ts",
);
const SettingsPanelModule = await import("../src/components/meet/SettingsPanel.tsx");
const SettingsPanel = SettingsPanelModule.default?.default ?? SettingsPanelModule.default;

/**
 * Server rendering reads a zustand store's INITIAL state (its server
 * snapshot), so setState() alone is invisible to renderToStaticMarkup.
 * Patch both, run, then restore.
 */
function withStoreState(store, patch, run) {
  const initial = store.getInitialState();
  const saved = Object.fromEntries(Object.keys(patch).map((key) => [key, initial[key]]));
  Object.assign(initial, patch);
  store.setState(patch);
  try {
    return run();
  } finally {
    Object.assign(initial, saved);
    store.setState(saved);
  }
}

const ALL_LAYOUTS = ["Grid", "Spotlight", "Sidebar", "Presenter", "Content", "PiP"];

function renderSettings() {
  return renderToStaticMarkup(
    React.createElement(SettingsPanel, {
      room: {},
      onClose() {},
      isAdmin: false,
      handleEndMeeting() {},
      setShowLeaveModal() {},
    }),
  );
}

/** Labels of the layout buttons, and which one is selected. */
function layoutButtons(html) {
  const buttons = [
    ...html.matchAll(
      /<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*?<span[^>]*>([^<]+)<\/span><\/button>/gs,
    ),
  ];
  return buttons
    .map(([, cls, label]) => ({
      label,
      selected: cls.includes("bg-md-primary text-md-on-primary"),
    }))
    .filter(({ label }) => ALL_LAYOUTS.includes(label));
}

// ============================================================================
// Webinar layouts: only Presenter and Spotlight, default Presenter
// ============================================================================

test("webinars offer only Presenter and Spotlight", () => {
  assert.deepEqual([...WEBINAR_LAYOUT_MODES].sort(), ["presenter", "spotlight"]);
});

test("webinars fall back to Presenter for any layout they don't offer; meets keep every layout", () => {
  for (const mode of ["grid", "sidebar", "content-first", "pip"]) {
    assert.equal(effectiveLayoutMode(mode, true), "presenter", mode);
    assert.equal(effectiveLayoutMode(mode, false), mode, mode);
  }
  for (const mode of ["presenter", "spotlight"]) {
    assert.equal(effectiveLayoutMode(mode, true), mode);
    assert.equal(effectiveLayoutMode(mode, false), mode);
  }
});

test("the webinar layout picker shows only Presenter and Spotlight, with Presenter selected by default", () => {
  withStoreState(componentStore, { meetDetails: { type: "webinar" }, layoutMode: "grid" }, () => {
    const buttons = layoutButtons(renderSettings());
    assert.deepEqual(
      buttons.map((b) => b.label),
      ["Spotlight", "Presenter"],
    );
    assert.deepEqual(
      buttons.filter((b) => b.selected).map((b) => b.label),
      ["Presenter"],
    );
  });
});

test("the meet layout picker keeps all six layouts with Grid as the default", () => {
  withStoreState(componentStore, { meetDetails: { type: "meet" }, layoutMode: "grid" }, () => {
    const buttons = layoutButtons(renderSettings());
    assert.deepEqual(
      buttons.map((b) => b.label),
      ALL_LAYOUTS,
    );
    assert.deepEqual(
      buttons.filter((b) => b.selected).map((b) => b.label),
      ["Grid"],
    );
  });
});

test("Presenter without a screen share looks exactly like the old default Grid view", () => {
  const participants = ["host", "panel-1", "panel-2"].map((id) => ({
    id,
    name: id,
    isLocal: false,
    isVideoEnabled: true,
    isAudioEnabled: true,
    isHandRaised: false,
    connectionQuality: "excellent",
  }));
  const base = {
    participants,
    screenShares: [],
    pinnedUsers: [],
    activeSpeakerId: null,
    viewportWidth: 1280,
    viewportHeight: 720,
  };
  assert.deepEqual(
    calculateLayout({ ...base, mode: "presenter" }),
    calculateLayout({ ...base, mode: "grid" }),
  );
});

// ============================================================================
// Timers removed
// ============================================================================

test("the meeting header no longer has a clock or duration timer", async () => {
  // ConferenceRoom needs a live Room to render, so check its source instead.
  const source = await readFile(
    new URL("../src/components/meet/ConferenceRoom.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /formatDuration|setDuration|<Clock\b/);
  const tile = await readFile(
    new URL("../src/components/meet/layout/ScreenShareTile.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(tile, /formatDuration|setDuration|startTimeRef/);
});

// ============================================================================
// Exit pages after leaving the room
// ============================================================================

test("disconnect reasons map to the matching exit page", () => {
  for (const [reason, page] of [
    [DisconnectReason.ROOM_DELETED, "ended"],
    [DisconnectReason.ROOM_CLOSED, "ended"],
    [DisconnectReason.PARTICIPANT_REMOVED, "removed"],
    [DisconnectReason.CLIENT_INITIATED, "left"],
    [DisconnectReason.SIGNAL_CLOSE, "lost"],
    [DisconnectReason.JOIN_FAILURE, "lost"],
    [DisconnectReason.STATE_MISMATCH, "lost"],
    [DisconnectReason.UNKNOWN_REASON, "lost"],
    [undefined, "lost"],
  ]) {
    assert.equal(exitReasonFor(reason), page, String(reason));
  }
});

test("the first exit reason wins, so 'ended' by this user is not overwritten by the disconnect", () => {
  const store = useMeetingStore.getState();
  store.resetMeetingStore();
  assert.equal(useMeetingStore.getState().exitReason, null);

  // The host/co-host clicks End: "ended" is recorded, then room.disconnect()
  // reports CLIENT_INITIATED, which maps to "left".
  store.setExitReason("ended");
  store.setExitReason(exitReasonFor(DisconnectReason.CLIENT_INITIATED));
  assert.equal(useMeetingStore.getState().exitReason, "ended");

  // Leave: "left" first, then the same client-initiated disconnect.
  store.resetMeetingStore();
  store.setExitReason("left");
  store.setExitReason("lost");
  assert.equal(useMeetingStore.getState().exitReason, "left");
});

test("Rejoin and a new meeting start from a clean exit state", () => {
  const store = useMeetingStore.getState();
  store.setExitReason("removed");
  store.setExitReason(null);
  assert.equal(useMeetingStore.getState().exitReason, null);
  store.setExitReason("lost");
  store.resetMeetingStore();
  assert.equal(useMeetingStore.getState().exitReason, null);
});

test("the exit pages: ended and removed have no Rejoin; left and lost do", async () => {
  // MeetingPageClient needs Next's router and a live room, so check the copy
  // and actions defined for each exit page in its source.
  const source = await readFile(
    new URL("../src/app/meet/[roomId]/MeetingPageClient.tsx", import.meta.url),
    "utf8",
  );
  const block = (key) =>
    source.match(new RegExp(`\\b${key}: \\{[\\s\\S]*?\\n      \\}`))?.[0] ?? "";
  assert.match(block("ended"), /action: null/);
  assert.match(block("removed"), /action: null/);
  assert.match(block("left"), /action: rejoin/);
  assert.match(block("lost"), /action: rejoin/);
  // The exit page is checked before the pre-join fallback.
  assert.ok(source.indexOf("if (exitReason)") < source.lastIndexOf("<PreJoinScreen"));
});

test("leaving and ending no longer redirect to the home page", async () => {
  const source = await readFile(
    new URL("../src/components/meet/ConferenceRoom.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /router\.push\("\/"\)/);
  assert.match(source, /setExitReason\("left"\)/);
  assert.match(source, /setExitReason\("ended"\)/);
});

// ============================================================================
// SheryMeet dark theme (colors only)
// ============================================================================

test("theme tokens use the SheryMeet dark palette", async () => {
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const token = (name) =>
    css.match(new RegExp(`--color-md-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1]?.toLowerCase();
  assert.equal(token("primary"), "#2d8cff"); // blue
  assert.equal(token("on-primary"), "#ffffff");
  assert.equal(token("tertiary"), "#2cce55"); // green for active/connected
  assert.equal(token("surface"), "#1a1a1a");
  assert.equal(token("surface-container"), "#242424");
  assert.equal(token("on-surface"), "#ffffff");
  // Fonts are unchanged.
  assert.match(css, /--font-sans: var\(--font-roboto\)/);
});

test("theme text contrast", async () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // White on #2d8cff is about 3.3:1: passes AA only for large/bold text (3:1),
  // not the 4.5:1 normal-text bar. Darken the primary if small labels sit on it.
  assert.ok(contrast("#ffffff", "#2d8cff") >= 3, "button text (large/bold)");
  assert.ok(contrast("#ffffff", "#1a1a1a") >= 4.5, "body text");
  assert.ok(contrast("#b3b3b3", "#242424") >= 4.5, "muted text on panels");
});
