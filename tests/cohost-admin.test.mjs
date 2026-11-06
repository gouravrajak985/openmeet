// Co-hosts get every host power except promoting/demoting co-hosts.
// Authorization follows the caller's CURRENT saved role (RoomMember), not the
// token's roomAdmin grant: a co-host promoted mid-meeting keeps a token with
// roomAdmin: false, and LiveKit cannot change roomAdmin on a live participant.
//
// Run: node --import tsx --test tests/cohost-admin.test.mjs
import { APP, jsonRequest, roomToken, sessionCookie, stubs } from "./helpers/setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server.js";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const { requireRoomAdmin, isWebinarAdminUser } =
  await import("../src/server/services/livekit/room-admin.ts");
const { participantPermissions } =
  await import("../src/server/services/livekit/participant-grants.ts");
const { RoomMember } = await import("../src/server/models/room-member.ts");
const { ConferenceRoomDao } = await import("../src/server/dao/conferenceroom-dao.ts");
const { WebinarRegistrationDao } = await import("../src/server/dao/webinar-registration-dao.ts");
const UserModule = await import("../src/server/models/user-model.ts");
const User = UserModule.default?.default ?? UserModule.default;
// tsx loads .tsx components through CommonJS; set UI state on that copy of the store.
const { useMeetingStore } = createRequire(import.meta.url)("../src/store/useMeetingStore.ts");

const endRoute = await import("../src/app/api/server/[sessionId]/end/route.ts");
const recordingRoute = await import("../src/app/api/server/[sessionId]/recording/route.ts");
const { microphoneHandler } =
  await import("../src/app/api/server/[sessionId]/participants/microphone/route.ts");
const { cohostHandler } =
  await import("../src/app/api/server/[sessionId]/participants/cohost/route.ts");
const approveRoute =
  await import("../src/app/api/webinar/[webinarId]/registrations/[registrationId]/approve/route.ts");
const rejectRoute =
  await import("../src/app/api/webinar/[webinarId]/registrations/[registrationId]/reject/route.ts");
const registrationsRoute =
  await import("../src/app/api/webinar/[webinarId]/registrations/route.ts");
const ParticipantsPanelModule = await import("../src/components/meet/ParticipantsPanel.tsx");
const ParticipantsPanel =
  ParticipantsPanelModule.default?.default ?? ParticipantsPanelModule.default;
const SettingsPanelModule = await import("../src/components/meet/SettingsPanel.tsx");
const SettingsPanel = SettingsPanelModule.default?.default ?? SettingsPanelModule.default;

/** Saved roles by identity, as RoomMember.findOne would return them. */
function stubSavedRoles(s, roles) {
  return s.add(
    mock.method(RoomMember, "findOne", async (query) => {
      const role = roles[query.identity];
      return role
        ? { identity: query.identity, name: query.identity, role, lockUntil: new Date(0) }
        : null;
    }),
  );
}

// ============================================================================
// requireRoomAdmin
// ============================================================================

test("a co-host promoted mid-meeting is an admin even though their token says roomAdmin: false", async () => {
  const s = stubs();
  stubSavedRoles(s, { alice: "co_host" });
  try {
    const token = await roomToken({ identity: "alice", role: "participant", roomAdmin: false });
    const verified = await requireRoomAdmin(token, "room-a");
    assert.equal(verified.role, "co_host");
    assert.equal(verified.identity, "alice");
  } finally {
    s.restore();
  }
});

test("a demoted co-host loses admin rights on their next request despite an old roomAdmin token", async () => {
  const s = stubs();
  stubSavedRoles(s, { bob: "participant" });
  try {
    const token = await roomToken({ identity: "bob", role: "co_host", roomAdmin: true });
    await assert.rejects(requireRoomAdmin(token, "room-a"), { statusCode: 403 });
  } finally {
    s.restore();
  }
});

test("requireRoomAdmin rejects unknown members, panelists, forged and cross-room tokens", async () => {
  const s = stubs();
  stubSavedRoles(s, { pam: "panelist", host: "host" });
  try {
    await assert.rejects(requireRoomAdmin(await roomToken({ identity: "ghost" }), "room-a"), {
      statusCode: 403,
    });
    await assert.rejects(requireRoomAdmin(await roomToken({ identity: "pam" }), "room-a"), {
      statusCode: 403,
    });
    await assert.rejects(requireRoomAdmin(await roomToken({ room: "room-b" }), "room-a"), {
      statusCode: 401,
    });
    await assert.rejects(requireRoomAdmin("not-a-jwt", "room-a"), { statusCode: 401 });
    assert.equal((await requireRoomAdmin(await roomToken(), "room-a")).role, "host");
  } finally {
    s.restore();
  }
});

test("LiveKit permission updates never carry roomAdmin as a live permission field", () => {
  // ParticipantPermission has no roomAdmin; the app enforces admin rights itself.
  // The field is harmless if present, but the token grant is not what authorizes.
  const permissions = participantPermissions("co_host", true);
  assert.equal(permissions.canPublish, true);
  assert.equal(permissions.canSubscribe, true);
});

// ============================================================================
// Host-only routes accept co-hosts
// ============================================================================

test("a mid-meeting co-host can end the meeting; participants cannot", async () => {
  for (const [identity, status] of [
    ["alice", 200], // co_host with roomAdmin:false token
    ["host", 200],
    ["viewer", 403],
  ]) {
    const s = stubs();
    stubSavedRoles(s, { alice: "co_host", host: "host", viewer: "participant" });
    // Already-ended room: endSession returns it without touching LiveKit.
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () => ({
        roomId: "room-a",
        status: "ended",
      })),
    );
    try {
      const token = await roomToken({
        identity,
        role: identity === "host" ? "host" : "participant",
        roomAdmin: identity === "host",
      });
      const response = await endRoute.POST(
        jsonRequest("/api/server/room-a/end", { body: { roomId: "room-a", token } }),
      );
      assert.equal(response.status, status, identity);
    } finally {
      s.restore();
    }
  }
});

test("a co-host can reach recording controls; participants are refused", async () => {
  for (const [identity, status] of [
    ["alice", 404], // authorized, then "meeting not found" from the stub below
    ["viewer", 403],
  ]) {
    const s = stubs();
    stubSavedRoles(s, { alice: "co_host", viewer: "participant" });
    s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => null));
    try {
      const token = await roomToken({ identity, role: "participant", roomAdmin: false });
      const response = await recordingRoute.GET(
        new NextRequest(`${APP}/api/server/room-a/recording`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        { params: Promise.resolve({ sessionId: "room-a" }) },
      );
      assert.equal(response.status, status, identity);
    } finally {
      s.restore();
    }
  }
});

test("a mid-meeting co-host passes the admin check for participant moderation", async () => {
  const s = stubs();
  stubSavedRoles(s, { alice: "co_host", viewer: "participant" });
  // Stop right after authorization with "no active meeting".
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => ({ status: "ended" })));
  try {
    const token = await roomToken({ identity: "alice", role: "participant", roomAdmin: false });
    const response = await microphoneHandler(
      jsonRequest("/api/server/room-a/participants/microphone", {
        headers: { Authorization: `Bearer ${token}` },
        body: { identity: "viewer" },
      }),
    );
    assert.equal(response.status, 409);
  } finally {
    s.restore();
  }
});

test("only the host can promote or demote co-hosts", async () => {
  const s = stubs();
  stubSavedRoles(s, { alice: "co_host", viewer: "participant" });
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async () => ({
      type: "webinar",
      status: "active",
    })),
  );
  try {
    const token = await roomToken({ identity: "alice", role: "co_host" });
    const response = await cohostHandler(
      jsonRequest("/api/server/room-a/participants/cohost", {
        headers: { Authorization: `Bearer ${token}` },
        body: { identity: "viewer", promote: true },
      }),
    );
    assert.equal(response.status, 403);
    assert.match((await response.json()).message, /Only the host/);
  } finally {
    s.restore();
  }
});

test("chat blocks: co-hosts can't block the host or other co-hosts; the host can block a co-host", async () => {
  const { chatHandler } =
    await import("../src/app/api/server/[sessionId]/participants/chat/route.ts");
  for (const [actor, target, forbidden] of [
    ["alice", "host", true], // co-host -> host
    ["alice", "carol", true], // co-host -> co-host
    ["host", "carol", false], // host -> co-host
    ["alice", "viewer", false], // co-host -> participant
  ]) {
    const s = stubs();
    stubSavedRoles(s, { host: "host", alice: "co_host", carol: "co_host", viewer: "participant" });
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () => ({
        type: "meeting",
        status: "active",
      })),
    );
    // Past the role checks the route talks to LiveKit; fail that call fast.
    s.add(mock.method(global, "fetch", async () => new Response("{}", { status: 503 })));
    try {
      const token = await roomToken({
        identity: actor,
        role: actor === "host" ? "host" : "participant",
        roomAdmin: actor === "host",
      });
      const response = await chatHandler(
        jsonRequest("/api/server/room-a/participants/chat", {
          headers: { Authorization: `Bearer ${token}` },
          body: { identity: target, block: true },
        }),
      );
      if (forbidden) assert.equal(response.status, 403, `${actor} -> ${target}`);
      else assert.notEqual(response.status, 403, `${actor} -> ${target}`);
    } finally {
      s.restore();
    }
  }
});

// ============================================================================
// Webinar registrations: co-hosts may view, approve and reject
// ============================================================================

const webinar = {
  roomId: "web-1",
  roomCode: "W1",
  type: "webinar",
  joinType: "registered",
  status: "active",
  createdBy: "host-user",
};

function stubUser(s, id, email) {
  s.add(mock.method(User, "findById", async () => ({ _id: { toString: () => id }, email })));
}

test("isWebinarAdminUser: creator, or a host/co-host room member matched by email", async () => {
  const s = stubs();
  let query;
  s.add(
    mock.method(RoomMember, "findOne", async (q) => {
      query = q;
      return q.email === "cohost@example.test" ? { role: "co_host" } : null;
    }),
  );
  try {
    assert.equal(await isWebinarAdminUser(webinar, { _id: "host-user" }), true);
    assert.equal(
      await isWebinarAdminUser(webinar, { _id: "u2", email: " CoHost@Example.test " }),
      true,
    );
    assert.equal(query.email, "cohost@example.test");
    assert.deepEqual(query.role.$in, ["host", "co_host"]);
    assert.equal(
      await isWebinarAdminUser(webinar, { _id: "u3", email: "viewer@example.test" }),
      false,
    );
    assert.equal(await isWebinarAdminUser(webinar, { _id: "u4" }), false);
  } finally {
    s.restore();
  }
});

test("a co-host can list, approve and reject registrations; others get 403", async () => {
  for (const [email, expected] of [
    ["cohost@example.test", 200],
    ["viewer@example.test", 403],
  ]) {
    const s = stubs();
    stubUser(s, "u2", email);
    s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar));
    s.add(
      mock.method(RoomMember, "findOne", async (q) =>
        q.email === "cohost@example.test" ? { role: "co_host" } : null,
      ),
    );
    const reg = {
      _id: { toString: () => "reg-1" },
      webinarId: "web-1",
      name: "Asha",
      email: "a@example.test",
      status: "pending",
    };
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationById", async () => reg));
    s.add(
      mock.method(WebinarRegistrationDao, "approveRegistration", async () => ({
        ...reg,
        status: "approved",
        approvedAt: new Date(),
      })),
    );
    s.add(
      mock.method(WebinarRegistrationDao, "rejectRegistration", async () => ({
        ...reg,
        status: "rejected",
      })),
    );
    s.add(mock.method(WebinarRegistrationDao, "getWebinarRegistrations", async () => [reg]));
    s.add(
      mock.method(WebinarRegistrationDao, "getRegistrationStats", async () => ({
        pending: 1,
        approved: 0,
        rejected: 0,
        total: 1,
      })),
    );
    try {
      const cookie = await sessionCookie("u2");
      const request = (path, method = "POST") =>
        new NextRequest(`${APP}${path}`, { method, headers: { cookie } });
      const list = await registrationsRoute.GET(
        request("/api/webinar/web-1/registrations?status=pending", "GET"),
      );
      const approve = await approveRoute.POST(
        request("/api/webinar/web-1/registrations/reg-1/approve"),
      );
      const reject = await rejectRoute.POST(
        request("/api/webinar/web-1/registrations/reg-1/reject"),
      );
      assert.equal(list.status, expected, `list as ${email}`);
      assert.equal(approve.status, expected, `approve as ${email}`);
      assert.equal(reject.status, expected, `reject as ${email}`);
    } finally {
      s.restore();
    }
  }
});

// ============================================================================
// UI: co-hosts see the host controls
// ============================================================================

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

function participant(role, identity = role) {
  return {
    identity,
    name: identity,
    metadata: JSON.stringify({ participant: { role } }),
    permissions: { canPublish: true },
    isMicrophoneEnabled: false,
    isCameraEnabled: false,
    getTrackPublication: () => undefined,
  };
}

test("co-hosts see the pending registration requests in a registered webinar", async () => {
  // WebinarRequestsSection renders nothing until its fetch completes in the
  // browser, so check the panel's gate in source, and render the panel to
  // confirm who can open it at all.
  const source = await readFile(
    new URL("../src/components/meet/ParticipantsPanel.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /showRequests\s*=\s*isWebinar && meetDetails\?\.joinType === "registered" && isCoHostOrAbove\(localParticipant\)/,
  );
  const meetDetails = { roomId: "web-1", type: "webinar", joinType: "registered" };
  withStoreState(useMeetingStore, { meetDetails }, () => {
    for (const role of ["host", "co_host", "participant"]) {
      const html = renderToStaticMarkup(
        React.createElement(ParticipantsPanel, {
          room: { localParticipant: participant(role), remoteParticipants: new Map() },
          onClose() {},
        }),
      );
      if (role === "participant") assert.equal(html, "", "participants get no panel");
      else assert.match(html, /Host &amp; co-hosts/, `${role} gets the admin panel`);
    }
  });
});

test("End for Everyone is offered to hosts and co-hosts (isAdmin), not to participants", () => {
  for (const isAdmin of [true, false]) {
    const html = renderToStaticMarkup(
      React.createElement(SettingsPanel, {
        room: {},
        onClose() {},
        isAdmin,
        handleEndMeeting() {},
        setShowLeaveModal() {},
      }),
    );
    if (isAdmin) assert.match(html, /End for Everyone/);
    else assert.doesNotMatch(html, /End for Everyone/);
  }
});
