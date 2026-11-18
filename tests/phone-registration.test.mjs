// Phone (OTP) webinar registration, pre-approved allowlists, and the
// registration-method rules.
//
// Needs module mocks for next/headers (cookies() only works inside a Next
// request). Run with:
//   node --import tsx --experimental-test-module-mocks --test tests/phone-registration.test.mjs
import { APP, jsonRequest, jsonResponse, sessionCookie, stubs } from "./helpers/setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { TokenVerifier } from "livekit-server-sdk";
import { NextRequest } from "next/server.js";

// --- next/headers cookie jar ------------------------------------------------
const jar = new Map();
mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({
      get: (name) => (jar.has(name) ? { name, value: jar.get(name).value } : undefined),
      set: (name, value, options) => jar.set(name, { value, options }),
      delete: (name) => jar.delete(name),
    }),
  },
});

const msg91 = await import("../src/server/utils/msg91.ts");
const { signPhoneSession, readPhoneSession } = await import("../src/server/utils/phone-session.ts");
const { config } = await import("../src/server/utils/config.ts");
const { ConferenceRoomDao } = await import("../src/server/dao/conferenceroom-dao.ts");
const { WebinarRegistrationDao } = await import("../src/server/dao/webinar-registration-dao.ts");
const { WebinarAllowlistDao } = await import("../src/server/dao/webinar-allowlist-dao.ts");
const { RoomMember } = await import("../src/server/models/room-member.ts");
const UserModule = await import("../src/server/models/user-model.ts");
const User = UserModule.default?.default ?? UserModule.default;
const { createSession } = await import("../src/server/services/meet/meet.services.ts");

const sendOtpRoute =
  await import("../src/app/api/webinar/[webinarId]/register/phone/send-otp/route.ts");
const verifyRoute =
  await import("../src/app/api/webinar/[webinarId]/register/phone/verify/route.ts");
const sessionRoute =
  await import("../src/app/api/webinar/[webinarId]/register/phone/session/route.ts");
const allowlistRoute = await import("../src/app/api/webinar/[webinarId]/allowlist/route.ts");
const registerRoute = await import("../src/app/api/webinar/[webinarId]/register/route.ts");

const WEBINAR = "web-1";
const PHONE = "9876543210";

function webinar(overrides = {}) {
  return {
    _id: "room-object-id",
    roomId: WEBINAR,
    roomCode: "ABC-DEF",
    type: "webinar",
    joinType: "registered",
    registrationMethod: "phone",
    status: "active",
    createdBy: "host-user",
    ...overrides,
  };
}

function registration(overrides = {}) {
  return {
    _id: { toString: () => "reg-1" },
    webinarId: WEBINAR,
    userId: null,
    name: "Asha",
    email: null,
    phone: PHONE,
    status: "pending",
    registeredAt: new Date(),
    ...overrides,
  };
}

/** Stubs MSG91: records calls and answers success unless `otpOk` is false. */
function stubMsg91(s, { otpOk = true } = {}) {
  const calls = [];
  s.add(
    mock.method(global, "fetch", async (url, options) => {
      const u = new URL(String(url));
      calls.push({ path: u.pathname, params: Object.fromEntries(u.searchParams), options });
      if (u.pathname.endsWith("/otp/verify")) {
        return jsonResponse(
          otpOk
            ? { type: "success", message: "OTP verified" }
            : { type: "error", message: "OTP not match" },
        );
      }
      return jsonResponse({ type: "success", request_id: "req-1" });
    }),
  );
  return calls;
}

/** generateToken() needs a room and creates/reads the RoomMember record. */
function stubTokenIssuing(s, room = webinar()) {
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => room));
  s.add(mock.method(RoomMember, "findOne", async () => null));
  s.add(
    mock.method(RoomMember, "findOneAndUpdate", async (query, update) => ({
      ...update.$setOnInsert,
      identity: query.identity,
      lockUntil: new Date(0),
    })),
  );
}

async function claims(token) {
  return new TokenVerifier(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET).verify(
    token,
  );
}

const sendOtp = (body) =>
  sendOtpRoute.POST(jsonRequest(`/api/webinar/${WEBINAR}/register/phone/send-otp`, { body }));
const verify = (body) =>
  verifyRoute.POST(jsonRequest(`/api/webinar/${WEBINAR}/register/phone/verify`, { body }));
const session = (cookie) =>
  sessionRoute.GET(
    new NextRequest(`${APP}/api/webinar/${WEBINAR}/register/phone/session`, {
      headers: cookie ? { cookie } : {},
    }),
  );

// ============================================================================
// Phone number normalization (India only, 10 digits)
// ============================================================================

test("phone numbers normalize to 10 digits from common Indian formats", () => {
  for (const input of [
    "9876543210",
    "+91 98765 43210",
    "+91-98765-43210",
    "919876543210",
    "09876543210",
    "(98765) 43210",
  ]) {
    assert.equal(msg91.normalizePhone(input), PHONE, input);
  }
});

test("only valid Indian mobile numbers are accepted", () => {
  assert.equal(msg91.isValidIndianPhone("9876543210"), true);
  assert.equal(msg91.isValidIndianPhone("+91 6123456789"), true);
  for (const bad of ["12345", "5876543210", "0000000000", "98765432101", "abcdefghij", ""]) {
    assert.equal(msg91.isValidIndianPhone(bad), false, bad);
  }
});

// ============================================================================
// MSG91 client
// ============================================================================

test("sendOtp calls MSG91 with +91, a 6-digit OTP, the template and the auth key", async () => {
  const s = stubs();
  const calls = stubMsg91(s);
  try {
    assert.deepEqual(await msg91.sendOtp("+91 98765 43210"), { success: true });
    assert.equal(calls.length, 1);
    assert.match(calls[0].path, /\/api\/v5\/otp$/);
    assert.equal(calls[0].params.mobile, `91${PHONE}`);
    assert.equal(calls[0].params.otp_length, "6");
    assert.equal(calls[0].params.template_id, "test-template");
    assert.equal(calls[0].params.otp_expiry, "5");
    assert.equal(calls[0].options.headers.authkey, "test-msg91-key");
  } finally {
    s.restore();
  }
});

test("verifyOtp succeeds only when MSG91 answers success", async () => {
  for (const otpOk of [true, false]) {
    const s = stubs();
    const calls = stubMsg91(s, { otpOk });
    try {
      const result = await msg91.verifyOtp(PHONE, "123456");
      assert.equal(result.success, otpOk);
      assert.equal(calls[0].params.otp, "123456");
      assert.equal(calls[0].params.mobile, `91${PHONE}`);
    } finally {
      s.restore();
    }
  }
});

test("MSG91 network failures and invalid numbers fail closed without throwing", async () => {
  const s = stubs();
  s.add(mock.method(global, "fetch", async () => Promise.reject(new Error("ECONNRESET"))));
  try {
    assert.equal((await msg91.sendOtp(PHONE)).success, false);
    assert.equal((await msg91.verifyOtp(PHONE, "123456")).success, false);
    assert.equal((await msg91.sendOtp("12345")).success, false);
  } finally {
    s.restore();
  }
});

test("phone OTP endpoints answer 503 when MSG91 is not configured", async () => {
  const original = config.MSG91_AUTH_KEY;
  config.MSG91_AUTH_KEY = undefined;
  try {
    assert.equal((await sendOtp({ phone: PHONE })).status, 503);
    assert.equal((await verify({ phone: PHONE, otp: "123456", name: "Asha" })).status, 503);
  } finally {
    config.MSG91_AUTH_KEY = original;
  }
});

// ============================================================================
// send-otp
// ============================================================================

test("phone routes read the webinar ID from the URL, not the word 'webinar'", async () => {
  // Regression: the routes used segments[length - 5], which is "webinar".
  jar.clear();
  const s = stubs();
  stubMsg91(s);
  const lookups = [];
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async (query) => {
      lookups.push(query.roomId);
      return webinar();
    }),
  );
  s.add(mock.method(RoomMember, "findOne", async () => null));
  s.add(
    mock.method(RoomMember, "findOneAndUpdate", async (query, update) => ({
      ...update.$setOnInsert,
      identity: query.identity,
      lockUntil: new Date(0),
    })),
  );
  s.add(
    mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () =>
      registration({ status: "approved" }),
    ),
  );
  try {
    await sendOtp({ phone: PHONE });
    await verify({ phone: PHONE, otp: "123456", name: "Asha" });
    await session();
    assert.ok(lookups.length >= 3);
    assert.ok(
      lookups.every((id) => id === WEBINAR),
      `looked up ${JSON.stringify(lookups)}`,
    );
  } finally {
    s.restore();
    jar.clear();
  }
});

test("send-otp sends an OTP for phone and either webinars", async () => {
  for (const registrationMethod of ["phone", "either"]) {
    const s = stubs();
    const calls = stubMsg91(s);
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
        webinar({ registrationMethod }),
      ),
    );
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => null));
    try {
      const response = await sendOtp({ phone: "+91 98765 43210" });
      assert.equal(response.status, 200, registrationMethod);
      assert.equal((await response.json()).data.phone, PHONE);
      assert.equal(calls.length, 1);
    } finally {
      s.restore();
    }
  }
});

test("send-otp refuses Google-only, legacy, ended, non-webinar and non-registered rooms", async () => {
  for (const [room, status] of [
    [webinar({ registrationMethod: "google" }), 400],
    [webinar({ registrationMethod: null }), 400], // created before phone registration existed
    [webinar({ status: "ended" }), 400],
    [webinar({ type: "meeting" }), 400],
    [webinar({ joinType: "anonymous" }), 400],
    [null, 404],
  ]) {
    const s = stubs();
    const calls = stubMsg91(s);
    s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => room));
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => null));
    try {
      assert.equal((await sendOtp({ phone: PHONE })).status, status, JSON.stringify(room));
      assert.equal(calls.length, 0, "no SMS may be sent");
    } finally {
      s.restore();
    }
  }
});

test("send-otp rejects invalid numbers before contacting MSG91", async () => {
  const s = stubs();
  const calls = stubMsg91(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  try {
    for (const phone of ["5876543210", "12345678901", "abcdefghij"]) {
      assert.equal((await sendOtp({ phone })).status, 400, phone);
    }
    assert.equal(calls.length, 0);
  } finally {
    s.restore();
  }
});

// ============================================================================
// verify
// ============================================================================

test("verify: a pre-approved phone is approved and gets a join token right away", async () => {
  jar.clear();
  const s = stubs();
  stubMsg91(s);
  stubTokenIssuing(s);
  let created;
  s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => null));
  s.add(
    mock.method(
      WebinarAllowlistDao,
      "isAllowed",
      async (_w, type, value) => type === "phone" && value === PHONE,
    ),
  );
  s.add(
    mock.method(WebinarRegistrationDao, "createRegistration", async (input) => {
      created = input;
      return registration({ ...input });
    }),
  );
  try {
    const response = await verify({ phone: "+91 98765 43210", otp: "123456", name: " Asha " });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.status, "approved");
    assert.equal(data.autoApproved, true);

    // Saved registration: no Google user, phone is the identifier.
    assert.equal(created.userId, null);
    assert.equal(created.phone, PHONE);
    assert.equal(created.status, "approved");
    assert.equal(created.name, "Asha");

    // LiveKit identity is derived from the phone; attendee rights only.
    const c = await claims(data.token);
    assert.equal(c.sub, `phone_${PHONE}`);
    assert.equal(c.video.room, WEBINAR);
    assert.equal(c.video.roomAdmin, false);
    assert.equal(c.video.canPublish, false);

    // Signed session cookie lets them rejoin without a new OTP.
    const cookie = jar.get(`webinar_phone_${WEBINAR}`);
    assert.ok(cookie);
    assert.equal(cookie.options.httpOnly, true);
    assert.notEqual(cookie.value, PHONE, "never the raw number");
    assert.equal(readPhoneSession(WEBINAR, cookie.value), PHONE);
  } finally {
    s.restore();
  }
});

test("verify: a phone not on the list is saved as pending without a token", async () => {
  jar.clear();
  const s = stubs();
  stubMsg91(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => null));
  s.add(mock.method(WebinarAllowlistDao, "isAllowed", async () => false));
  let created;
  s.add(
    mock.method(WebinarRegistrationDao, "createRegistration", async (input) => {
      created = input;
      return registration({ ...input });
    }),
  );
  try {
    const response = await verify({ phone: PHONE, otp: "123456", name: "Asha" });
    const { data } = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.status, "pending");
    assert.equal(data.token, undefined);
    assert.equal(created.status, "pending");
    // A session is kept so a manual refresh can see the host's approval.
    assert.equal(readPhoneSession(WEBINAR, jar.get(`webinar_phone_${WEBINAR}`)?.value), PHONE);
  } finally {
    s.restore();
  }
});

test("verify: no list at all means every phone registration is pending", async () => {
  const s = stubs();
  stubMsg91(s);
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
      webinar({ registrationMethod: "either" }),
    ),
  );
  s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => null));
  s.add(mock.method(WebinarAllowlistDao, "isAllowed", async () => false));
  s.add(
    mock.method(WebinarRegistrationDao, "createRegistration", async (input) =>
      registration({ ...input }),
    ),
  );
  try {
    const { data } = await (await verify({ phone: PHONE, otp: "123456", name: "Asha" })).json();
    assert.equal(data.status, "pending");
  } finally {
    s.restore();
  }
});

test("verify: a wrong OTP is rejected and nothing is saved", async () => {
  jar.clear();
  const s = stubs();
  stubMsg91(s, { otpOk: false });
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  const create = s.add(
    mock.method(WebinarRegistrationDao, "createRegistration", async () => registration()),
  );
  try {
    assert.equal((await verify({ phone: PHONE, otp: "000000", name: "Asha" })).status, 400);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(jar.size, 0);
  } finally {
    s.restore();
  }
});

test("verify: OTP must be 6 digits and a name is required", async () => {
  const s = stubs();
  const calls = stubMsg91(s);
  try {
    for (const body of [
      { phone: PHONE, otp: "12345", name: "Asha" },
      { phone: PHONE, otp: "1234567", name: "Asha" },
      { phone: PHONE, otp: "12a456", name: "Asha" },
      { phone: PHONE, otp: "123456", name: "" },
      { phone: PHONE, otp: "123456" },
    ]) {
      assert.equal((await verify(body)).status, 400, JSON.stringify(body));
    }
    assert.equal(calls.length, 0);
  } finally {
    s.restore();
  }
});

test("verify: the same phone cannot register twice; returning users keep their status", async () => {
  for (const [status, expected] of [
    ["approved", 200],
    ["pending", 200],
    ["rejected", 403],
  ]) {
    jar.clear();
    const s = stubs();
    stubMsg91(s);
    stubTokenIssuing(s);
    s.add(
      mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () =>
        registration({ status }),
      ),
    );
    const create = s.add(
      mock.method(WebinarRegistrationDao, "createRegistration", async () => registration()),
    );
    try {
      const response = await verify({ phone: PHONE, otp: "123456", name: "Someone Else" });
      assert.equal(response.status, expected, status);
      assert.equal(create.mock.callCount(), 0, "no second registration");
      if (status === "approved") {
        const { data } = await response.json();
        assert.equal(data.status, "approved");
        assert.equal(data.name, "Asha", "keeps the saved name");
        assert.equal((await claims(data.token)).sub, `phone_${PHONE}`);
      }
      if (status === "pending") {
        assert.equal((await response.json()).data.status, "pending");
      }
    } finally {
      s.restore();
    }
  }
});

test("verify refuses webinars that don't allow phone registration", async () => {
  const s = stubs();
  const calls = stubMsg91(s);
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
      webinar({ registrationMethod: "google" }),
    ),
  );
  try {
    assert.equal((await verify({ phone: PHONE, otp: "123456", name: "Asha" })).status, 400);
    assert.equal(calls.length, 0, "OTP is not even checked");
  } finally {
    s.restore();
  }
});

// ============================================================================
// session (rejoin without OTP; valid until the webinar ends)
// ============================================================================

test("session: an approved phone session rejoins with a fresh token", async () => {
  const s = stubs();
  stubTokenIssuing(s);
  s.add(
    mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () =>
      registration({ status: "approved" }),
    ),
  );
  jar.set(`webinar_phone_${WEBINAR}`, { value: signPhoneSession(WEBINAR, PHONE) });
  try {
    const { data } = await (await session()).json();
    assert.equal(data.hasSession, true);
    assert.equal(data.status, "approved");
    assert.equal((await claims(data.token)).sub, `phone_${PHONE}`);
  } finally {
    s.restore();
    jar.clear();
  }
});

test("session: pending sessions report pending, so a manual refresh shows approval", async () => {
  const s = stubs();
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(
    mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () =>
      registration({ status: "pending" }),
    ),
  );
  jar.set(`webinar_phone_${WEBINAR}`, { value: signPhoneSession(WEBINAR, PHONE) });
  try {
    const { data } = await (await session()).json();
    assert.equal(data.hasSession, true);
    assert.equal(data.status, "pending");
    assert.equal(data.token, undefined);
  } finally {
    s.restore();
    jar.clear();
  }
});

test("session ends with the webinar, and is dropped for rejected or unknown registrations", async () => {
  for (const [room, reg, reason] of [
    [webinar({ status: "ended" }), registration({ status: "approved" }), "webinar_ended"],
    [null, registration({ status: "approved" }), "webinar_ended"],
    [webinar(), null, "registration_not_found"],
    [webinar(), registration({ status: "rejected" }), "registration_rejected"],
  ]) {
    const s = stubs();
    s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => room));
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () => reg));
    jar.set(`webinar_phone_${WEBINAR}`, { value: signPhoneSession(WEBINAR, PHONE) });
    try {
      const { data } = await (await session()).json();
      assert.equal(data.hasSession, false, reason);
      assert.equal(data.reason, reason);
      assert.equal(jar.has(`webinar_phone_${WEBINAR}`), false, "cookie cleared");
    } finally {
      s.restore();
      jar.clear();
    }
  }
});

test("session without a cookie has no session", async () => {
  jar.clear();
  const { data } = await (await session()).json();
  assert.equal(data.hasSession, false);
});

test("SECURITY: a phone session cookie cannot be forged to join as someone else", async () => {
  // Without a signature, setting webinar_phone_<id>=<any approved number> by
  // hand would return that attendee's join token without an OTP. Raw numbers,
  // tampered signatures and cookies copied from another webinar must all be
  // rejected and cleared.
  const forgeries = [
    PHONE, // raw number
    `${PHONE}.not-a-signature`,
    `9123456789.${signPhoneSession(WEBINAR, PHONE).split(".")[1]}`, // signature of another number
    signPhoneSession("other-webinar", PHONE), // copied from another webinar
    `../${PHONE}.${signPhoneSession(WEBINAR, PHONE).split(".")[1]}`,
  ];
  for (const value of forgeries) {
    const s = stubs();
    stubTokenIssuing(s);
    const lookup = s.add(
      mock.method(WebinarRegistrationDao, "getRegistrationByPhone", async () =>
        registration({ status: "approved" }),
      ),
    );
    jar.set(`webinar_phone_${WEBINAR}`, { value });
    try {
      const { data } = await (await session()).json();
      assert.equal(data.token, undefined, `forged cookie ${value} must not yield a join token`);
      assert.equal(data.hasSession, false);
      assert.equal(data.reason, "invalid_session");
      assert.equal(lookup.mock.callCount(), 0, "no registration lookup for a forged value");
      assert.equal(jar.has(`webinar_phone_${WEBINAR}`), false, "forged cookie cleared");
    } finally {
      s.restore();
      jar.clear();
    }
  }
});

test("phone session values verify only for the webinar and number they were issued for", () => {
  const value = signPhoneSession(WEBINAR, PHONE);
  assert.equal(readPhoneSession(WEBINAR, value), PHONE);
  assert.equal(readPhoneSession("other-webinar", value), null);
  assert.equal(readPhoneSession(WEBINAR, undefined), null);
  assert.equal(readPhoneSession(WEBINAR, ""), null);
  assert.equal(readPhoneSession(WEBINAR, value.slice(0, -1)), null);
});

// ============================================================================
// Pre-approved lists (allowlist API)
// ============================================================================

function allowlistRequest(method, cookie, body, query = "") {
  return new NextRequest(`${APP}/api/webinar/${WEBINAR}/allowlist${query}`, {
    method,
    headers: { "Content-Type": "application/json", cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function stubUser(s, user = { _id: { toString: () => "host-user" }, email: "host@example.test" }) {
  s.add(mock.method(User, "findById", async () => user));
  return user;
}

test("allowlist import parses comma/newline lists, normalizes phones and drops invalid entries", async () => {
  const s = stubs();
  stubUser(s);
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
      webinar({ registrationMethod: "either" }),
    ),
  );
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 3 })));
  const added = [];
  s.add(
    mock.method(WebinarAllowlistDao, "addEntries", async (webinarId, type, values) => {
      added.push({ webinarId, type, values });
      return values.length - 1; // one already existed
    }),
  );
  try {
    const cookie = await sessionCookie("host-user");
    const phones = "+91 98765 43210, 09123456789\n8123456789\r\nnot-a-phone,12345";
    const response = await allowlistRoute.POST(
      allowlistRequest("POST", cookie, { type: "phone", values: phones }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(added[0], {
      webinarId: WEBINAR,
      type: "phone",
      values: ["9876543210", "9123456789", "8123456789"],
    });
    const { data } = await response.json();
    assert.equal(data.parsed, 3);
    assert.equal(data.added, 2);
    assert.equal(data.duplicates, 1);

    const emails = "A@Example.test,\nb@example.test\nnot-an-email";
    await allowlistRoute.POST(allowlistRequest("POST", cookie, { type: "email", values: emails }));
    assert.deepEqual(added[1].values, ["a@example.test", "b@example.test"]);
  } finally {
    s.restore();
  }
});

test("allowlist import handles thousands of entries in one paste", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 5000 })));
  let received;
  s.add(
    mock.method(WebinarAllowlistDao, "addEntries", async (_w, _t, values) => {
      received = values;
      return values.length;
    }),
  );
  try {
    const values = Array.from({ length: 5000 }, (_, i) => `9${String(i).padStart(9, "0")}`).join(
      "\n",
    );
    const response = await allowlistRoute.POST(
      allowlistRequest("POST", await sessionCookie("host-user"), { type: "phone", values }),
    );
    assert.equal(response.status, 200);
    assert.equal(received.length, 5000);
  } finally {
    s.restore();
  }
});

test("allowlist is editable until the webinar ends, then locked", async () => {
  const s = stubs();
  stubUser(s);
  s.add(
    mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar({ status: "ended" })),
  );
  const add = s.add(mock.method(WebinarAllowlistDao, "addEntries", async () => 1));
  const clear = s.add(mock.method(WebinarAllowlistDao, "clearAll", async () => 1));
  try {
    const cookie = await sessionCookie("host-user");
    assert.equal(
      (
        await allowlistRoute.POST(
          allowlistRequest("POST", cookie, { type: "phone", values: PHONE }),
        )
      ).status,
      400,
    );
    assert.equal((await allowlistRoute.DELETE(allowlistRequest("DELETE", cookie))).status, 400);
    assert.equal(add.mock.callCount() + clear.mock.callCount(), 0);
  } finally {
    s.restore();
  }
});

test("allowlist: only the host or a co-host may read or change it; signed-out users get 401", async () => {
  const s = stubs();
  stubUser(s, { _id: { toString: () => "stranger" }, email: "stranger@example.test" });
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(RoomMember, "findOne", async () => null)); // not a room host/co-host
  const add = s.add(mock.method(WebinarAllowlistDao, "addEntries", async () => 1));
  try {
    const cookie = await sessionCookie("stranger");
    assert.equal((await allowlistRoute.GET(allowlistRequest("GET", cookie))).status, 403);
    assert.equal(
      (
        await allowlistRoute.POST(
          allowlistRequest("POST", cookie, { type: "phone", values: PHONE }),
        )
      ).status,
      403,
    );
    assert.equal((await allowlistRoute.DELETE(allowlistRequest("DELETE", cookie))).status, 403);
    assert.equal(add.mock.callCount(), 0);
    assert.equal((await allowlistRoute.GET(allowlistRequest("GET", ""))).status, 401);
  } finally {
    s.restore();
  }
});

test("allowlist: a co-host of the webinar can manage it", async () => {
  const s = stubs();
  stubUser(s, { _id: { toString: () => "cohost-user" }, email: "CoHost@Example.test" });
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  let memberQuery;
  s.add(
    mock.method(RoomMember, "findOne", async (query) => {
      memberQuery = query;
      return { role: "co_host" };
    }),
  );
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 0 })));
  try {
    const response = await allowlistRoute.GET(
      allowlistRequest("GET", await sessionCookie("cohost-user")),
    );
    assert.equal(response.status, 200);
    assert.equal(memberQuery.email, "cohost@example.test");
    assert.deepEqual(memberQuery.role.$in, ["host", "co_host"]);
  } finally {
    s.restore();
  }
});

test("allowlist DELETE clears one type or everything", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 0 })));
  const byType = s.add(mock.method(WebinarAllowlistDao, "clearByType", async () => 2));
  const all = s.add(mock.method(WebinarAllowlistDao, "clearAll", async () => 5));
  try {
    const cookie = await sessionCookie("host-user");
    await allowlistRoute.DELETE(allowlistRequest("DELETE", cookie, undefined, "?type=phone"));
    await allowlistRoute.DELETE(allowlistRequest("DELETE", cookie, undefined, "?type=email"));
    await allowlistRoute.DELETE(allowlistRequest("DELETE", cookie));
    assert.deepEqual(
      byType.mock.calls.map((c) => c.arguments[1]),
      ["phone", "email"],
    );
    assert.equal(all.mock.callCount(), 1);
  } finally {
    s.restore();
  }
});

test("allowlist DAO normalizes values on lookup and counts only new entries on insert", async () => {
  const WebinarAllowlist = (await import("../src/server/models/webinar-allowlist.ts")).default;
  const Model = WebinarAllowlist.default ?? WebinarAllowlist;
  const s = stubs();
  let lookup;
  s.add(
    mock.method(Model, "findOne", async (query) => {
      lookup = query;
      return { _id: "x" };
    }),
  );
  s.add(
    mock.method(Model, "insertMany", async () => {
      const error = new Error("E11000 duplicate key");
      error.insertedDocs = [{}, {}];
      throw error;
    }),
  );
  try {
    assert.equal(await WebinarAllowlistDao.isAllowed(WEBINAR, "email", "  A@Example.test "), true);
    assert.equal(lookup.value, "a@example.test");
    assert.equal(await WebinarAllowlistDao.addEntries(WEBINAR, "phone", ["1", "2", "3", "  "]), 2);
  } finally {
    s.restore();
  }
});

// ============================================================================
// Google registration with the pre-approved email list
// ============================================================================

function registerRequest(cookie, body = { name: "Asha" }) {
  return new NextRequest(`${APP}/api/webinar/${WEBINAR}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

test("Google registration: a pre-approved email is approved, others are pending", async () => {
  for (const [onList, status] of [
    [true, "approved"],
    [false, "pending"],
  ]) {
    const s = stubs();
    stubUser(s, { _id: { toString: () => "user-1" }, email: "asha@example.test" });
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
        webinar({ registrationMethod: "either" }),
      ),
    );
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationByUser", async () => null));
    s.add(
      mock.method(
        WebinarAllowlistDao,
        "isAllowed",
        async (_w, type, value) => onList && type === "email" && value === "asha@example.test",
      ),
    );
    let created;
    s.add(
      mock.method(WebinarRegistrationDao, "createRegistration", async (input) => {
        created = input;
        return { ...registration(input), _id: { toString: () => "reg-g" } };
      }),
    );
    try {
      const response = await registerRoute.POST(registerRequest(await sessionCookie("user-1")));
      assert.equal(response.status, 200, status);
      assert.equal(created.status, status);
      assert.equal(created.email, "asha@example.test", "email comes from the session");
      assert.equal(created.userId, "user-1");
      assert.equal((await response.json()).data.autoApproved, onList);
    } finally {
      s.restore();
    }
  }
});

test("Google registration is refused on phone-only webinars and allowed on google, either and legacy", async () => {
  for (const [registrationMethod, status] of [
    ["phone", 400],
    ["google", 200],
    ["either", 200],
    [null, 200],
  ]) {
    const s = stubs();
    stubUser(s, { _id: { toString: () => "user-1" }, email: "asha@example.test" });
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
        webinar({ registrationMethod }),
      ),
    );
    s.add(mock.method(WebinarRegistrationDao, "getRegistrationByUser", async () => null));
    s.add(mock.method(WebinarAllowlistDao, "isAllowed", async () => false));
    s.add(
      mock.method(WebinarRegistrationDao, "createRegistration", async (input) =>
        registration(input),
      ),
    );
    try {
      const response = await registerRoute.POST(registerRequest(await sessionCookie("user-1")));
      assert.equal(response.status, status, String(registrationMethod));
    } finally {
      s.restore();
    }
  }
});

// ============================================================================
// "Either" mode and registration-method setup
// ============================================================================

test("either mode: the same person may hold one Google and one phone registration", async () => {
  const { default: RegistrationModule } =
    await import("../src/server/models/webinar-registration.ts");
  const Registration = RegistrationModule.default ?? RegistrationModule;
  const indexes = Registration.schema.indexes();
  const byUser = indexes.find(([fields]) => fields.webinarId === 1 && fields.userId === 1);
  const byPhone = indexes.find(([fields]) => fields.webinarId === 1 && fields.phone === 1);
  // Unique within a method...
  assert.equal(byUser[1].unique, true);
  assert.equal(byPhone[1].unique, true);
  // ...but only among registrations of that method, so a phone registration
  // (userId null) never collides with a Google one (phone null).
  assert.deepEqual(byUser[1].partialFilterExpression, { userId: { $ne: null } });
  assert.deepEqual(byPhone[1].partialFilterExpression, { phone: { $ne: null } });
  assert.notEqual(Registration.schema.path("userId").isRequired, true);
  assert.notEqual(Registration.schema.path("email").isRequired, true);
});

test("registrationMethod is saved only for registered webinars", async () => {
  const s = stubs();
  const saved = [];
  s.add(mock.method(User, "findById", async () => ({ _id: "u1", wallet: { coins: 1000 } })));
  s.add(
    mock.method(User, "findByIdAndUpdate", async () => ({ _id: "u1", wallet: { coins: 999 } })),
  );
  s.add(
    mock.method(ConferenceRoomDao, "createConferenceRoom", async (input) => {
      saved.push(input);
      return { ...input, _id: "r1" };
    }),
  );
  try {
    for (const [type, joinType, registrationMethod, expected] of [
      ["webinar", "registered", "phone", "phone"],
      ["webinar", "registered", "either", "either"],
      ["webinar", "registered", "google", "google"],
      ["webinar", "anonymous", "phone", null],
      ["meet", undefined, "phone", null],
    ]) {
      await createSession({ userId: "u1", type, joinType, registrationMethod }).catch(() => {});
      assert.equal(
        saved.at(-1)?.registrationMethod ?? null,
        expected,
        `${type}/${joinType}/${registrationMethod}`,
      );
    }
  } finally {
    s.restore();
  }
});

test("OTP guessing is capped per phone number, and SMS sends are throttled", async () => {
  const s = stubs();
  const calls = stubMsg91(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  const keys = [];
  s.add(
    mock.method(global.appStoreSingleton, "checkRateLimit", async (key, limit, windowSeconds) => {
      keys.push({ key, limit, windowSeconds });
      // IP limits pass; the per-phone limits are exhausted.
      return { allowed: !key.startsWith("otp-"), remaining: 0, reset: 60 };
    }),
  );
  try {
    assert.equal((await verify({ phone: PHONE, otp: "123456", name: "Asha" })).status, 429);
    assert.equal((await sendOtp({ phone: PHONE })).status, 429);
    assert.equal(calls.length, 0, "MSG91 is not called once the limit is hit");
    const verifyKey = keys.find((k) => k.key.startsWith("otp-verify:"));
    assert.equal(verifyKey.key, `otp-verify:${PHONE}`, "keyed on the phone, not the webinar");
    assert.equal(verifyKey.limit, 5);
    assert.equal(verifyKey.windowSeconds, 5 * 60);
    assert.ok(keys.some((k) => k.key === `otp-send:${PHONE}`));
  } finally {
    s.restore();
  }
});

test("phone numbers are masked in logs", () => {
  assert.equal(msg91.maskPhone("9876543210"), "********10");
  assert.equal(msg91.maskPhone("+91 98765 43210"), "**********10");
});

test("allowlist import accepts an already split list as well as pasted text", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 2 })));
  let received;
  s.add(
    mock.method(WebinarAllowlistDao, "addEntries", async (_w, _t, values) => {
      received = values;
      return values.length;
    }),
  );
  try {
    const response = await allowlistRoute.POST(
      allowlistRequest("POST", await sessionCookie("host-user"), {
        type: "phone",
        values: ["+91 98765 43210", "09123456789", "nope"],
      }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(received, ["9876543210", "9123456789"]);
  } finally {
    s.restore();
  }
});

test("allowlist GET ?entries lists one type's entries for the host", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 1, phones: 2 })));
  let askedType;
  let askedLimit;
  s.add(
    mock.method(WebinarAllowlistDao, "getEntries", async (_w, type, limit) => {
      askedType = type;
      askedLimit = limit;
      return [
        { value: "9876543210", createdAt: new Date("2026-11-06T10:00:00Z") },
        { value: "9123456789", createdAt: new Date("2026-11-06T09:00:00Z") },
      ];
    }),
  );
  try {
    const cookie = await sessionCookie("host-user");
    const { data } = await (
      await allowlistRoute.GET(allowlistRequest("GET", cookie, undefined, "?entries=phone"))
    ).json();
    assert.equal(askedType, "phone");
    assert.equal(askedLimit, 20000, "the cap is applied in the database query");
    assert.deepEqual(
      data.entries.map((e) => e.value),
      ["9876543210", "9123456789"],
    );
    assert.deepEqual(data.stats, { emails: 1, phones: 2 });
    // Without ?entries only the counts come back.
    const plain = (await (await allowlistRoute.GET(allowlistRequest("GET", cookie))).json()).data;
    assert.equal(plain.entries, undefined);
  } finally {
    s.restore();
  }
});

test("allowlist DELETE ?type&value removes one entry (phones normalised), 404 when missing", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 1 })));
  const removed = [];
  s.add(
    mock.method(WebinarAllowlistDao, "removeEntry", async (_w, type, value) => {
      removed.push([type, value]);
      return value === "9876543210";
    }),
  );
  const clearAll = s.add(mock.method(WebinarAllowlistDao, "clearAll", async () => 9));
  try {
    const cookie = await sessionCookie("host-user");
    const ok = await allowlistRoute.DELETE(
      allowlistRequest("DELETE", cookie, undefined, "?type=phone&value=%2B91%2098765%2043210"),
    );
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).data.deleted, 1);
    assert.deepEqual(removed[0], ["phone", "9876543210"]);
    const missing = await allowlistRoute.DELETE(
      allowlistRequest("DELETE", cookie, undefined, "?type=phone&value=9000000000"),
    );
    assert.equal(missing.status, 404);
    assert.equal(clearAll.mock.callCount(), 0, "a single delete never clears the list");
  } finally {
    s.restore();
  }
});

test("allowlist import refuses oversized requests before touching the database", async () => {
  const s = stubs();
  stubUser(s);
  s.add(mock.method(ConferenceRoomDao, "getConferenceRoom", async () => webinar()));
  const add = s.add(mock.method(WebinarAllowlistDao, "addEntries", async () => 0));
  try {
    const cookie = await sessionCookie("host-user");
    const tooMany = Array.from({ length: 20001 }, (_, i) => `9${String(i).padStart(9, "0")}`);
    for (const values of [tooMany, tooMany.join("\n"), "9".repeat(1_000_001)]) {
      const response = await allowlistRoute.POST(
        allowlistRequest("POST", cookie, { type: "phone", values }),
      );
      assert.equal(response.status, 400);
    }
    assert.equal(add.mock.callCount(), 0);
  } finally {
    s.restore();
  }
});

test("allowlist import only takes the list types the webinar's registration uses", async () => {
  for (const [registrationMethod, type, status] of [
    ["phone", "phone", 200],
    ["phone", "email", 400],
    ["google", "email", 200],
    ["google", "phone", 400],
    [null, "phone", 400], // older webinars register with Google
    ["either", "email", 200],
    ["either", "phone", 200],
  ]) {
    const s = stubs();
    stubUser(s);
    s.add(
      mock.method(ConferenceRoomDao, "getConferenceRoom", async () =>
        webinar({ registrationMethod }),
      ),
    );
    s.add(mock.method(WebinarAllowlistDao, "getStats", async () => ({ emails: 0, phones: 0 })));
    s.add(mock.method(WebinarAllowlistDao, "addEntries", async (_w, _t, v) => v.length));
    try {
      const values = type === "email" ? "a@example.test" : "9876543210";
      const response = await allowlistRoute.POST(
        allowlistRequest("POST", await sessionCookie("host-user"), { type, values }),
      );
      assert.equal(response.status, status, `${registrationMethod} + ${type}`);
    } finally {
      s.restore();
    }
  }
});
