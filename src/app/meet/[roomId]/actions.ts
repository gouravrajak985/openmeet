interface VerifyTokenParams {
  roomId: string;
  token: string;
  password?: string;
}

export enum StatusType {
  Scheduled = "scheduled",
  Active = "active",
  Ended = "ended",
}

export enum ConferenceRoomType {
  Webinar = "webinar",
  Meeting = "meet",
}

export enum JoinType {
  Registered = "registered",
  Anonymous = "anonymous",
}

interface PublicMeetDetails {
  roomId: string;
  roomCode: string;
  status: StatusType;
  type: ConferenceRoomType;
  joinType?: JoinType | null;
  registrationMethod?: "google" | "phone" | "either" | null;
  isRecording: boolean;
  isTranscription: boolean;
  hasPasscode: boolean;
  startedAt: Date | null;
  endedAt: Date | null;
  brandName?: string | null;
}

interface VerifyTokenResponse {
  success: boolean;
  message?: string;
  data?: {
    token?: string;
    meet?: PublicMeetDetails;
    meetStatus?: StatusType;
    roomAdmin?: boolean;
  };
}

interface MeetingDetailsResponse {
  success: boolean;
  data?: {
    status?: StatusType;
  };
}

interface StartMeetingResponse {
  success: boolean;
  message?: string;
}

interface EndMeetingResponse {
  success: boolean;
  message?: string;
}

export async function verifyMeetingToken({
  roomId,
  token,
  password,
}: VerifyTokenParams): Promise<VerifyTokenResponse> {
  const res = await fetch(`/api/server/${roomId}/verify-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, token, password: password || undefined }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

export async function getMeetingDetails(
  roomId: string,
  token: string,
): Promise<MeetingDetailsResponse> {
  const res = await fetch(`/api/server/${roomId}/details`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return { success: false };
  }
  return res.json();
}

export async function startMeeting(roomId: string, token: string): Promise<StartMeetingResponse> {
  const res = await fetch(`/api/server/${roomId}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, token }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

export async function endMeeting(roomId: string, token: string): Promise<EndMeetingResponse> {
  const res = await fetch(`/api/server/${roomId}/end`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, token }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

interface GetMeetTokenParams {
  roomId: string;
  name: string;
}

interface GetMeetTokenResponse {
  success: boolean;
  message?: string;
  data?: {
    token?: string;
    meet?: PublicMeetDetails;
    meetStatus?: StatusType;
    /** The meeting is locked: ask to join (KnockGate) instead of joining straight away. */
    waitingRoom?: boolean;
  };
}

/**
 * Get a participant token for meet type sessions.
 * Used when joining via joinUrl without a pre-existing token.
 */
export async function getMeetToken({
  roomId,
  name,
}: GetMeetTokenParams): Promise<GetMeetTokenResponse> {
  const res = await fetch(`/api/server/${roomId}/get-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

// Registration status enum for registered webinars
export enum RegistrationStatus {
  Pending = "pending",
  Approved = "approved",
  Rejected = "rejected",
}

interface RegistrationStatusResponse {
  success: boolean;
  message?: string;
  data?: {
    registered: boolean;
    isHost: boolean;
    registration?: {
      id: string;
      status: RegistrationStatus;
      name: string;
      email: string;
      registeredAt: string;
      approvedAt?: string;
    };
    webinar: {
      roomId: string;
      status: StatusType;
    };
  };
}

interface RegisterWebinarResponse {
  success: boolean;
  message?: string;
  data?: {
    registrationId: string;
    status: RegistrationStatus;
    name: string;
    email: string;
    registeredAt: string;
    alreadyRegistered: boolean;
  };
}

interface WebinarTokenResponse {
  success: boolean;
  message?: string;
  data?: {
    token?: string;
    meet?: PublicMeetDetails;
    meetStatus?: StatusType;
    isHost?: boolean;
    roomAdmin?: boolean;
    requiresRegistration?: boolean;
    status?: string;
  };
}

/**
 * Get registration status for a registered webinar.
 */
export async function getWebinarRegistrationStatus(
  webinarId: string,
): Promise<RegistrationStatusResponse> {
  const res = await fetch(`/api/webinar/${webinarId}/registration-status`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

/**
 * Register for a webinar.
 */
export async function registerForWebinar(
  webinarId: string,
  name: string,
): Promise<RegisterWebinarResponse> {
  const res = await fetch(`/api/webinar/${webinarId}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

/**
 * Get token for a registered webinar (requires authentication and approved registration).
 */
export async function getWebinarToken(webinarId: string): Promise<WebinarTokenResponse> {
  const res = await fetch(`/api/webinar/${webinarId}/get-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { success: false, message: error.message || `Request failed with status ${res.status}` };
  }
  return res.json();
}

/**
 * Check if user is authenticated (has valid session).
 */
export async function checkAuthSession(): Promise<{
  authenticated: boolean;
  user?: { id: string; email: string; name: string; image?: string };
}> {
  const res = await fetch(`/api/v1/auth/session`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    return { authenticated: false };
  }
  const data = await res.json();
  if (data.user) {
    return { authenticated: true, user: data.user };
  }
  return { authenticated: false };
}

/**
 * Send OTP for phone registration.
 */
export async function sendPhoneOtp(
  webinarId: string,
  phone: string,
): Promise<{ success: boolean; message?: string; data?: { phone: string } }> {
  const res = await fetch(`/api/webinar/${webinarId}/register/phone/send-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ phone }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return {
      success: false,
      message: error.message || error.error || `Request failed with status ${res.status}`,
    };
  }
  return res.json();
}

/**
 * Verify OTP and complete phone registration.
 */
export async function verifyPhoneOtp(
  webinarId: string,
  phone: string,
  otp: string,
  name: string,
): Promise<{
  success: boolean;
  message?: string;
  data?: {
    status: "approved" | "pending";
    token?: string;
    name: string;
    registrationId: string;
    autoApproved?: boolean;
  };
}> {
  const res = await fetch(`/api/webinar/${webinarId}/register/phone/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ phone, otp, name }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return {
      success: false,
      message: error.message || error.error || `Request failed with status ${res.status}`,
    };
  }
  return res.json();
}

/**
 * Check phone session for rejoin.
 */
export async function checkPhoneSession(webinarId: string): Promise<{
  success: boolean;
  data?: {
    hasSession: boolean;
    status?: "approved" | "pending";
    name?: string;
    phone?: string;
    token?: string;
    reason?: string;
  };
}> {
  const res = await fetch(`/api/webinar/${webinarId}/register/phone/session`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    return { success: false };
  }
  return res.json();
}
