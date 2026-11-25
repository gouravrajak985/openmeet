"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import type { Room } from "livekit-client";
import { useMeetingStore } from "@/store/useMeetingStore";
import { useRoomConnection } from "@/hooks/media-server/useRoomConnection";
import { initEmbedBridge, emitEmbedEvent } from "@/components/meet/embed-bridge";
import PreJoinScreen from "@/components/meet/PreJoinScreen";
import ConferenceRoom from "@/components/meet/ConferenceRoom";
import {
  Loader2,
  Clock,
  RefreshCw,
  Lock,
  LogIn,
  UserPlus,
  XCircle,
  LogOut,
  UserX,
  WifiOff,
  CheckCircle2,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { extractUserFromToken } from "@/lib/token-utils";
import { type LayoutMode, WEBINAR_LAYOUT_MODES } from "@/components/meet/layout/types";
import {
  verifyMeetingToken,
  getMeetingDetails,
  startMeeting,
  endMeeting,
  getMeetToken,
  StatusType,
  ConferenceRoomType,
  JoinType,
  RegistrationStatus,
  checkAuthSession,
  getWebinarRegistrationStatus,
  registerForWebinar,
  getWebinarToken,
  sendPhoneOtp,
  verifyPhoneOtp,
  checkPhoneSession,
} from "./actions";
import { RegistrationMethod } from "@/server/types/conferenceroom.types";
interface MeetingPageClientProps {
  roomId: string;
  token: string;
}

export enum GateStatus {
  VERIFYING = "verifying",
  NO_ACCESS = "noAccess",
  WAITING_HOST = "waitingHost",
  READY = "ready",
  ERROR = "error",
  MEET_JOIN = "meetJoin", // For meet type: user needs to enter name
  // Registered webinar states
  WEBINAR_AUTH_REQUIRED = "webinarAuthRequired", // User needs to login
  WEBINAR_REGISTER = "webinarRegister", // User needs to register
  WEBINAR_PENDING = "webinarPending", // Registration pending approval
  WEBINAR_REJECTED = "webinarRejected", // Registration rejected
  // Phone registration states
  WEBINAR_PHONE_REGISTER = "webinarPhoneRegister", // Phone OTP registration
  WEBINAR_CHOOSE_METHOD = "webinarChooseMethod", // Choose Google or Phone
}

function GateScreen({
  eyebrow,
  icon,
  title,
  description,
  tone = "primary",
  children,
}: {
  eyebrow?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  tone?: "primary" | "error";
  children?: React.ReactNode;
}) {
  const discTone =
    tone === "error"
      ? "bg-md-error-container text-md-on-error-container"
      : "bg-md-primary text-md-on-primary";
  const eyebrowTone = tone === "error" ? "text-md-error" : "text-md-primary";

  return (
    <div className="min-h-screen bg-md-surface flex flex-col justify-center items-center p-4 short:p-3 animate-fade-in">
      <div className="flex flex-col items-center text-center max-w-xl">
        {/* Status disc */}
        <div
          className={`w-[104px] h-[104px] short:w-[64px] short:h-[64px] rounded-full flex items-center justify-center mb-10 short:mb-4 ${discTone} [&>svg]:short:w-6 [&>svg]:short:h-6`}
        >
          {icon}
        </div>

        {eyebrow && (
          <p
            className={`mb-5 short:mb-2 text-[11px] short:text-[9px] font-semibold uppercase tracking-[0.28em] ${eyebrowTone}`}
          >
            {eyebrow}
          </p>
        )}

        <h1 className="font-display text-5xl md:text-6xl short:text-2xl font-bold tracking-tight text-md-on-surface mb-5 short:mb-2 text-balance">
          {title}
        </h1>

        <p className="text-lg short:text-sm text-md-on-surface-variant leading-relaxed mb-11 short:mb-4 max-w-md text-balance">
          {description}
        </p>

        <div className="w-full max-w-sm flex flex-col items-center gap-4 short:gap-2">
          {children}
        </div>
      </div>
    </div>
  );
}

export default function MeetingPageClient({ roomId, token }: MeetingPageClientProps) {
  // Defining the meeting store and local state for managing the meeting page.
  const {
    username,
    isConnected,
    isConnecting,
    setUsername,
    setEmail,
    setMeetingInfo,
    setConnectionStatus,
    resetMeetingStore,
    meetDetails,
    setMeetDetails,
    exitReason,
  } = useMeetingStore();

  const [serverUrl, setServerUrl] = useState("");
  const [hasEntered, setHasEntered] = useState(false);
  const [activeToken, setActiveToken] = useState("");
  const [gateStatus, setGateStatus] = useState<GateStatus>(GateStatus.VERIFYING);

  const [gateMessage, setGateMessage] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  // Host with a room that isn't live yet: the pre-join button starts it.
  const [isRoomAdmin, setIsRoomAdmin] = useState(false);
  const [hostNeedsStart, setHostNeedsStart] = useState(false);
  const verifyParamsRef = useRef({ token: "", password: "" });
  // Host and co-host join with mic and camera off; they turn them on when the
  // class starts. Applied once per page load, so a rejoin keeps their choice.
  const hostMediaDefaultsAppliedRef = useRef(false);
  const applyHostMediaDefaults = () => {
    if (hostMediaDefaultsAppliedRef.current) return;
    hostMediaDefaultsAppliedRef.current = true;
    const store = useMeetingStore.getState();
    store.setAudioEnabled(false);
    store.setVideoEnabled(false);
  };
  const roomRef = useRef<Room | null>(null);
  const gateStatusRef = useRef<GateStatus>(GateStatus.VERIFYING);
  const wasConnectedRef = useRef(false);

  // Registered webinar state
  const [authUser, setAuthUser] = useState<{
    id: string;
    email: string;
    name: string;
    image?: string;
  } | null>(null);
  const [registrationName, setRegistrationName] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  // Phone registration state
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneOtp, setPhoneOtp] = useState("");
  const [phoneName, setPhoneName] = useState("");
  const [phoneStep, setPhoneStep] = useState<"phone" | "otp">("phone");
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [webinarRegistrationMethod, setWebinarRegistrationMethod] =
    useState<RegistrationMethod | null>(null);

  // Verifies the meeting token and updates the gate status accordingly.
  const verifyToken = useCallback(async () => {
    const { token, password } = verifyParamsRef.current;
    setGateStatus(GateStatus.VERIFYING);
    try {
      const result = await verifyMeetingToken({ roomId, token, password });
      if (!result.success) {
        setGateMessage(result.message || "Could not verify this meeting token.");
        setGateStatus(GateStatus.ERROR);
        return;
      }
      if (result.data?.meetStatus === StatusType.Ended) {
        setGateMessage("This meeting has already ended.");
        setGateStatus(GateStatus.ERROR);
        emitEmbedEvent("meeting-ended", { roomId });
        return;
      }
      if (result.data?.token) {
        setActiveToken(result.data.token);
      }
      if (result.data?.meet) {
        setMeetDetails(result.data.meet);
      }
      const isActive = result.data?.meetStatus === StatusType.Active;
      if (result.data?.roomAdmin) {
        applyHostMediaDefaults();
        // Hosts go straight to the device preview; its button starts the
        // room when it isn't live yet, or just joins when it already is.
        setIsRoomAdmin(true);
        setHostNeedsStart(!isActive);
        setGateStatus(GateStatus.READY);
      } else {
        setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
      }
    } catch (err) {
      setGateMessage("Could not reach the server to verify this meeting link.");
      setGateStatus(GateStatus.ERROR);
    }
  }, [roomId, setMeetDetails]);

  // While a participant waits for the host, poll until the meeting goes active.
  // Poll every 20-30s with random jitter to avoid thundering herd.
  useEffect(() => {
    if (gateStatus !== GateStatus.WAITING_HOST) return;
    let timeoutId: NodeJS.Timeout;
    const poll = async () => {
      try {
        const result = await getMeetingDetails(roomId, verifyParamsRef.current.token);
        if (result.success && result.data?.status === StatusType.Active) {
          setGateStatus(GateStatus.READY);
          return;
        } else if (result.success && result.data?.status === StatusType.Ended) {
          setGateMessage("This meeting has already ended.");
          setGateStatus(GateStatus.ERROR);
          emitEmbedEvent("meeting-ended", { roomId });
          return;
        }
      } catch {
        // Transient network errors are fine here; keep polling.
      }
      // Schedule next poll with 20-30s jitter
      timeoutId = setTimeout(poll, 20000 + Math.random() * 10000);
    };
    // Initial poll after jittered delay
    timeoutId = setTimeout(poll, 20000 + Math.random() * 10000);
    return () => clearTimeout(timeoutId);
  }, [gateStatus, roomId]);

  // Periodically refresh token while on prejoin screen to prevent expiration during idle time
  useEffect(() => {
    if (gateStatus !== GateStatus.READY || hasEntered) return;
    const refreshToken = async () => {
      try {
        const result = await verifyMeetingToken({
          roomId,
          token: verifyParamsRef.current.token,
        });
        if (result.success && result.data?.token) {
          setActiveToken(result.data.token);
        }
      } catch {
        // Silent refresh failure is fine; will retry on next interval
      }
    };
    // Refresh token every 60 seconds while idle on prejoin
    const interval = setInterval(refreshToken, 60000);
    return () => clearInterval(interval);
  }, [gateStatus, hasEntered, roomId]);
  // Host-triggered: creates the LiveKit room, activates the meeting, and
  // (only if the meet was created with recording enabled) starts Egress.
  const handleStartMeeting = useCallback(async (): Promise<boolean> => {
    setIsStarting(true);
    try {
      const result = await startMeeting(roomId, verifyParamsRef.current.token);
      if (result.success) {
        setHostNeedsStart(false);
        return true;
      }
      // Already started elsewhere (another tab or co-host)? Then just join.
      const check = await verifyMeetingToken({ roomId, token: verifyParamsRef.current.token });
      if (check.success && check.data?.meetStatus === StatusType.Active) {
        setHostNeedsStart(false);
        return true;
      }
      toast.error(result.message || "Failed to start the meeting.");
      return false;
    } catch {
      toast.error("Could not reach the server to start the meeting.");
      return false;
    } finally {
      setIsStarting(false);
    }
  }, [roomId]);
  // Reset the meeting store state, extract token from prop or hash, and extract user info from token
  useEffect(() => {
    resetMeetingStore();
    let resolvedToken = token || "";
    let resolvedPassword = "";
    if (typeof window !== "undefined") {
      // Check hash fragment (prevents parameter logging in server-side logs)
      const hash = window.location.hash.substring(1);
      if (hash) {
        const params = new URLSearchParams(hash);
        resolvedToken = params.get("token") || resolvedToken;
        resolvedPassword = params.get("password") || "";
      }
    }
    const timer = setTimeout(async () => {
      if (!resolvedToken) {
        try {
          const res = await fetch(`/api/server/${roomId}/details`);
          if (res.ok) {
            const result = await res.json();
            // Allow joining for: meet type OR webinar with anonymous join
            const isMeet = result.data?.type === ConferenceRoomType.Meeting;
            const isWebinarAnonymous =
              result.data?.type === ConferenceRoomType.Webinar &&
              result.data?.joinType === JoinType.Anonymous;
            const isWebinarRegistered =
              result.data?.type === ConferenceRoomType.Webinar &&
              (result.data?.joinType === JoinType.Registered ||
                result.data?.requiresRegistration === true);

            if (result.success && (isMeet || isWebinarAnonymous)) {
              setMeetDetails(result.data);
              if (result.data.status === StatusType.Ended) {
                setGateMessage("This session has already ended.");
                setGateStatus(GateStatus.ERROR);
                return;
              }
              setGateStatus(GateStatus.MEET_JOIN);
              return;
            }

            // Handle registered webinar
            if (result.success && isWebinarRegistered) {
              setMeetDetails(result.data);
              const regMethod = result.data.registrationMethod as RegistrationMethod | undefined;
              setWebinarRegistrationMethod(regMethod ?? RegistrationMethod.Google);

              if (result.data.status === StatusType.Ended) {
                setGateMessage("This webinar has already ended.");
                setGateStatus(GateStatus.ERROR);
                return;
              }

              // Check for phone session first (allows rejoin without re-OTP)
              if (
                regMethod === RegistrationMethod.Phone ||
                regMethod === RegistrationMethod.Either
              ) {
                const phoneSession = await checkPhoneSession(roomId);
                if (phoneSession.success && phoneSession.data?.hasSession) {
                  if (phoneSession.data.status === "approved" && phoneSession.data.token) {
                    setActiveToken(phoneSession.data.token);
                    verifyParamsRef.current = { token: phoneSession.data.token, password: "" };
                    const detailsRes = await getMeetingDetails(roomId, phoneSession.data.token);
                    const isActive = detailsRes.data?.status === StatusType.Active;
                    setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
                    return;
                  } else if (phoneSession.data.status === "pending") {
                    setGateStatus(GateStatus.WEBINAR_PENDING);
                    return;
                  }
                }
              }

              // Check if user is authenticated (Google)
              const authResult = await checkAuthSession();

              // Route based on registration method
              if (regMethod === RegistrationMethod.Phone) {
                // The host (signed in with Google) opening the join link goes
                // straight in instead of being asked for a phone number.
                if (authResult.authenticated) {
                  const regStatus = await getWebinarRegistrationStatus(roomId);
                  if (regStatus.success && regStatus.data?.isHost) {
                    const tokenResult = await getWebinarToken(roomId);
                    if (tokenResult.success && tokenResult.data?.token) {
                      setActiveToken(tokenResult.data.token);
                      verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
                      const isActive = tokenResult.data.meetStatus === StatusType.Active;
                      applyHostMediaDefaults();
                      setIsRoomAdmin(true);
                      setHostNeedsStart(!isActive);
                      setGateStatus(GateStatus.READY);
                      return;
                    }
                  }
                }
                // Phone only - show phone registration
                setGateStatus(GateStatus.WEBINAR_PHONE_REGISTER);
                return;
              } else if (regMethod === RegistrationMethod.Either) {
                // Either - let user choose (but check if already registered via Google)
                if (authResult.authenticated) {
                  setAuthUser(authResult.user!);
                  setRegistrationName(authResult.user!.name);
                  const regStatus = await getWebinarRegistrationStatus(roomId);
                  if (regStatus.success && regStatus.data?.isHost) {
                    const tokenResult = await getWebinarToken(roomId);
                    if (tokenResult.success && tokenResult.data?.token) {
                      setActiveToken(tokenResult.data.token);
                      verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
                      const isActive = tokenResult.data.meetStatus === StatusType.Active;
                      applyHostMediaDefaults();
                      setIsRoomAdmin(true);
                      setHostNeedsStart(!isActive);
                      setGateStatus(GateStatus.READY);
                      return;
                    }
                  }
                  if (regStatus.success && regStatus.data?.registered) {
                    const status = regStatus.data.registration?.status;
                    if (status === RegistrationStatus.Approved) {
                      const tokenResult = await getWebinarToken(roomId);
                      if (tokenResult.success && tokenResult.data?.token) {
                        setActiveToken(tokenResult.data.token);
                        verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
                        const isActive = tokenResult.data.meetStatus === StatusType.Active;
                        setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
                        return;
                      }
                    } else if (status === RegistrationStatus.Pending) {
                      setGateStatus(GateStatus.WEBINAR_PENDING);
                      return;
                    } else if (status === RegistrationStatus.Rejected) {
                      setGateStatus(GateStatus.WEBINAR_REJECTED);
                      return;
                    }
                  } else if (regStatus.success) {
                    // User is authenticated but not registered - show registration form
                    setGateStatus(GateStatus.WEBINAR_REGISTER);
                    return;
                  }
                }
                setGateStatus(GateStatus.WEBINAR_CHOOSE_METHOD);
                return;
              }

              // Google only registration (default)
              if (!authResult.authenticated) {
                setGateStatus(GateStatus.WEBINAR_AUTH_REQUIRED);
                return;
              }

              // User is authenticated - check registration status
              setAuthUser(authResult.user!);
              setRegistrationName(authResult.user!.name);

              const regStatus = await getWebinarRegistrationStatus(roomId);
              if (!regStatus.success) {
                setGateMessage(regStatus.message || "Could not check registration status.");
                setGateStatus(GateStatus.ERROR);
                return;
              }

              // Check if user is host
              if (regStatus.data?.isHost) {
                // Host can get token directly
                const tokenResult = await getWebinarToken(roomId);
                if (tokenResult.success && tokenResult.data?.token) {
                  setActiveToken(tokenResult.data.token);
                  verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
                  const isActive = tokenResult.data.meetStatus === StatusType.Active;
                  applyHostMediaDefaults();
                  setIsRoomAdmin(true);
                  setHostNeedsStart(!isActive);
                  setGateStatus(GateStatus.READY);
                  return;
                }
              }

              // Check registration status
              if (!regStatus.data?.registered) {
                setGateStatus(GateStatus.WEBINAR_REGISTER);
                return;
              }

              const status = regStatus.data.registration?.status;
              if (status === RegistrationStatus.Pending) {
                setGateStatus(GateStatus.WEBINAR_PENDING);
                return;
              }

              if (status === RegistrationStatus.Rejected) {
                setGateStatus(GateStatus.WEBINAR_REJECTED);
                return;
              }

              // Approved - get token
              if (status === RegistrationStatus.Approved) {
                const tokenResult = await getWebinarToken(roomId);
                if (tokenResult.success && tokenResult.data?.token) {
                  setActiveToken(tokenResult.data.token);
                  verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
                  const isActive = tokenResult.data.meetStatus === StatusType.Active;
                  setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
                  return;
                } else {
                  setGateMessage(tokenResult.message || "Could not get access token.");
                  setGateStatus(GateStatus.ERROR);
                  return;
                }
              }

              setGateStatus(GateStatus.WEBINAR_REGISTER);
              return;
            }
          }
        } catch {
          // Failed to fetch details - proceed with NO_ACCESS
        }

        setGateStatus(GateStatus.NO_ACCESS);
        return;
      }

      // Extract user metadata from the JWT token
      const userMeta = extractUserFromToken(resolvedToken);
      if (userMeta?.name) {
        setUsername(userMeta.name);
      }
      if (userMeta?.email) {
        setEmail(userMeta.email);
      }

      setActiveToken(resolvedToken);
      verifyParamsRef.current = { token: resolvedToken, password: resolvedPassword };

      verifyToken();
    }, 0);
    return () => {
      clearTimeout(timer);
      resetMeetingStore();
    };
  }, [resetMeetingStore, roomId, token, setUsername, setEmail, verifyToken, setMeetDetails]);
  // Handle join for meet type sessions (participants entering name)
  const handleMeetJoin = useCallback(
    async (enteredName: string) => {
      setConnectionStatus(true, false, null);
      try {
        const envUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;
        if (!envUrl) {
          throw new Error(
            "NEXT_PUBLIC_LIVEKIT_URL environment variable is not defined on the client",
          );
        }

        // Get token using the entered name
        const result = await getMeetToken({ roomId, name: enteredName });
        if (!result.success || !result.data?.token) {
          setConnectionStatus(false, false, null);
          toast.error(result.message || "Unable to join the meeting.");
          return;
        }

        // Check if meeting is active
        if (result.data.meetStatus === StatusType.Ended) {
          setConnectionStatus(false, false, null);
          toast.error("This meeting has already ended.");
          return;
        }

        // If meeting hasn't started yet, show waiting screen
        if (result.data.meetStatus === StatusType.Scheduled) {
          setActiveToken(result.data.token);
          verifyParamsRef.current = { token: result.data.token, password: "" };
          setGateStatus(GateStatus.WAITING_HOST);
          setConnectionStatus(false, false, null);
          return;
        }

        const joinToken = result.data.token;
        setActiveToken(joinToken);
        setUsername(enteredName);
        setServerUrl(envUrl);
        setMeetingInfo(roomId, joinToken);
        setGateStatus(GateStatus.READY);
        setHasEntered(true);
      } catch {
        setConnectionStatus(false, false, null);
        toast.error("Could not join the meeting. Please try again.");
      }
    },
    [roomId, setConnectionStatus, setMeetingInfo, setUsername],
  );

  // Handle webinar registration
  const handleWebinarRegister = useCallback(async () => {
    if (!registrationName.trim()) {
      toast.error("Please enter your name");
      return;
    }
    setIsRegistering(true);
    try {
      const result = await registerForWebinar(roomId, registrationName.trim());
      if (!result.success) {
        toast.error(result.message || "Failed to register");
        return;
      }
      if (result.data?.status === RegistrationStatus.Pending) {
        setGateStatus(GateStatus.WEBINAR_PENDING);
      } else if (result.data?.status === RegistrationStatus.Approved) {
        // Rare case: auto-approved, get token
        const tokenResult = await getWebinarToken(roomId);
        if (tokenResult.success && tokenResult.data?.token) {
          setActiveToken(tokenResult.data.token);
          verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
          const isActive = tokenResult.data.meetStatus === StatusType.Active;
          setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
        }
      }
      toast.success(result.message || "Registration submitted!");
    } catch {
      toast.error("Could not complete registration. Please try again.");
    } finally {
      setIsRegistering(false);
    }
  }, [roomId, registrationName]);

  // Check registration status (for pending users to refresh)
  const checkRegistrationStatus = useCallback(async () => {
    setIsCheckingStatus(true);
    try {
      // For phone users, check phone session
      if (phoneStep === "otp" || phoneNumber) {
        const phoneSession = await checkPhoneSession(roomId);
        if (phoneSession.success && phoneSession.data?.hasSession) {
          if (phoneSession.data.status === "approved" && phoneSession.data.token) {
            setActiveToken(phoneSession.data.token);
            verifyParamsRef.current = { token: phoneSession.data.token, password: "" };
            const detailsRes = await getMeetingDetails(roomId, phoneSession.data.token);
            const isActive = detailsRes.data?.status === StatusType.Active;
            setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
            toast.success("You've been approved! You can now join.");
            return;
          } else if (phoneSession.data.status === "pending") {
            toast.info("Still waiting for host approval");
            return;
          }
        }
        toast.info("Still waiting for host approval");
        return;
      }

      // For Google users
      const regStatus = await getWebinarRegistrationStatus(roomId);
      if (!regStatus.success) {
        toast.error(regStatus.message || "Could not check status");
        return;
      }

      const status = regStatus.data?.registration?.status;
      if (status === RegistrationStatus.Approved) {
        // Get token
        const tokenResult = await getWebinarToken(roomId);
        if (tokenResult.success && tokenResult.data?.token) {
          setActiveToken(tokenResult.data.token);
          verifyParamsRef.current = { token: tokenResult.data.token, password: "" };
          const isActive = tokenResult.data.meetStatus === StatusType.Active;
          setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
          toast.success("You've been approved! You can now join.");
        }
      } else if (status === RegistrationStatus.Rejected) {
        setGateStatus(GateStatus.WEBINAR_REJECTED);
      } else {
        toast.info("Still waiting for host approval");
      }
    } catch {
      toast.error("Could not check status. Please try again.");
    } finally {
      setIsCheckingStatus(false);
    }
  }, [roomId, phoneStep, phoneNumber]);

  // Redirect to Google login for registered webinars
  const handleWebinarLogin = useCallback(() => {
    // Use relative path for redirect (security: prevents open redirect)
    if (typeof window !== "undefined") {
      const relativePath = window.location.pathname + window.location.hash;
      window.location.href = `/api/v1/auth/google?redirect=${encodeURIComponent(relativePath)}`;
    }
  }, []);

  // Send OTP for phone registration
  const handleSendOtp = useCallback(async () => {
    const cleaned = phoneNumber.replace(/\D/g, "").replace(/^0+/, "");
    if (cleaned.length !== 10 || !/^[6-9]/.test(cleaned)) {
      toast.error("Please enter a valid 10-digit Indian mobile number");
      return;
    }
    setIsSendingOtp(true);
    try {
      const result = await sendPhoneOtp(roomId, cleaned);
      if (!result.success) {
        toast.error(result.message || "Failed to send OTP");
        return;
      }
      setPhoneStep("otp");
      setOtpCooldown(30);
      toast.success("OTP sent to your phone");
    } catch {
      toast.error("Could not send OTP. Please try again.");
    } finally {
      setIsSendingOtp(false);
    }
  }, [roomId, phoneNumber]);

  // Countdown for resend OTP
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown(otpCooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  // Verify OTP and complete phone registration
  const handleVerifyOtp = useCallback(async () => {
    if (!phoneName.trim()) {
      toast.error("Please enter your name");
      return;
    }
    if (phoneOtp.length !== 4 || !/^\d+$/.test(phoneOtp)) {
      toast.error("Please enter a valid 4-digit OTP");
      return;
    }
    const cleaned = phoneNumber.replace(/\D/g, "").replace(/^0+/, "");
    setIsVerifyingOtp(true);
    try {
      const result = await verifyPhoneOtp(roomId, cleaned, phoneOtp, phoneName.trim());
      if (!result.success) {
        toast.error(result.message || "Invalid OTP");
        return;
      }
      if (result.data?.status === "approved" && result.data.token) {
        setActiveToken(result.data.token);
        verifyParamsRef.current = { token: result.data.token, password: "" };
        const detailsRes = await getMeetingDetails(roomId, result.data.token);
        const isActive = detailsRes.data?.status === StatusType.Active;
        setGateStatus(isActive ? GateStatus.READY : GateStatus.WAITING_HOST);
        toast.success(
          result.data.autoApproved ? "Verified and approved!" : "Verified! You can now join.",
        );
      } else {
        setGateStatus(GateStatus.WEBINAR_PENDING);
        toast.success("Registration submitted! Waiting for host approval.");
      }
    } catch {
      toast.error("Could not verify OTP. Please try again.");
    } finally {
      setIsVerifyingOtp(false);
    }
  }, [roomId, phoneNumber, phoneOtp, phoneName]);

  // Handle the user clicking the "Join" button to enter the meeting.
  const handleJoin = useCallback(async () => {
    // Set the connection status to indicate that we are attempting to join the meeting.
    setConnectionStatus(true, false, null);
    try {
      if (activeToken) {
        const envUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;
        if (!envUrl) {
          throw new Error(
            "NEXT_PUBLIC_LIVEKIT_URL environment variable is not defined on the client",
          );
        }
        // Verify the meeting token before attempting to join.
        const result = await verifyMeetingToken({
          roomId,
          token: verifyParamsRef.current.token,
        });
        if (!result.success || result.data?.meetStatus !== StatusType.Active) {
          setConnectionStatus(false, false, null);
          toast.error(result.message || "Unable to join the meeting.");
          return;
        }
        const joinToken = result.data.token || activeToken;
        setActiveToken(joinToken);
        setServerUrl(envUrl);
        setMeetingInfo(roomId, joinToken);
        setHasEntered(true);
      } else {
        toast.error("Token is not available, not access to join meeting.");
        setHasEntered(false);
        setConnectionStatus(false, false, null);
      }
    } catch {
      setConnectionStatus(false, false, null);
      toast.error("Could not verify meeting access. Please try again.");
    }
  }, [activeToken, roomId, setConnectionStatus, setMeetingInfo]);
  // Fresh LiveKit token for an automatic rejoin after a lost connection (the
  // join token may be near its expiry in a long class). null = meeting ended.
  const activeTokenRef = useRef(activeToken);
  useEffect(() => {
    activeTokenRef.current = activeToken;
  }, [activeToken]);
  const getFreshToken = useCallback(async () => {
    const { token, password } = verifyParamsRef.current;
    const result = await verifyMeetingToken({ roomId, token, password });
    if (!result.success) throw new Error(result.message || "Could not verify meeting access");
    if (result.data?.meetStatus === StatusType.Ended) return null;
    if (result.data?.meetStatus !== StatusType.Active) throw new Error("Meeting is not active");
    return result.data.token || activeTokenRef.current;
  }, [roomId]);
  // Establish the room connection using the server URL and the active token if the user has entered.
  const room = useRoomConnection({
    serverUrl,
    token: hasEntered ? activeToken : "",
    getFreshToken,
  });
  // Keep a reference to the room connection for use in other hooks and callbacks.
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  // Keep a reference to the current gate status for use in other hooks and callbacks.
  useEffect(() => {
    gateStatusRef.current = gateStatus;
  }, [gateStatus]);
  // Embed SDK bridge: when this page runs inside the Sherymeet embed SDK's
  // iframe, report lifecycle events and honor commands.
  useEffect(() => {
    const store = useMeetingStore.getState();
    const cleanup = initEmbedBridge({
      getStatusSnapshot: () => ({ gateStatus: gateStatusRef.current, roomId }),
      onLeave: () => {
        roomRef.current?.disconnect();
      },
      onEnd: async () => {
        try {
          await endMeeting(roomId, verifyParamsRef.current.token);
          emitEmbedEvent("meeting-ended", { roomId });
        } catch (err) {
          emitEmbedEvent("error", { message: "Failed to end the meeting" });
        }
        roomRef.current?.disconnect();
      },
      onToggleCamera: (enabled) => {
        if (enabled !== undefined) {
          store.setVideoEnabled(enabled);
        } else {
          store.toggleCamera();
        }
      },
      onToggleMic: (enabled) => {
        if (enabled !== undefined) {
          store.setAudioEnabled(enabled);
        } else {
          store.toggleMicrophone();
        }
      },
      onToggleScreenShare: (enabled) => {
        store.toggleScreenShare(enabled);
      },
      onRaiseHand: (raised) => {
        store.toggleHandRaise(raised);
      },
      onSetLayout: (mode) => {
        const layout = mode as LayoutMode;
        // Webinars offer only Presenter and Spotlight; ignore other requests.
        const isWebinar = useMeetingStore.getState().meetDetails?.type === "webinar";
        if (isWebinar && !WEBINAR_LAYOUT_MODES.includes(layout)) return;
        store.setLayoutMode(layout);
      },
      onGetState: () => {
        const s = useMeetingStore.getState();
        const local = roomRef.current?.localParticipant;
        emitEmbedEvent("state-changed", {
          isConnected: s.isConnected,
          roomId: s.roomId || null,
          localParticipant: local
            ? {
                id: local.identity,
                name: local.name || local.identity,
                isLocal: true,
                isCameraEnabled: local.isCameraEnabled,
                isMicEnabled: local.isMicrophoneEnabled,
                isScreenSharing: local.isScreenShareEnabled,
                isHandRaised: s.raisedHands.includes(local.identity),
              }
            : null,
          participants: [],
          isCameraEnabled: s.videoEnabled,
          isMicEnabled: s.audioEnabled,
          isScreenSharing: s.isScreenSharing,
          isHandRaised: s.isHandRaised,
          layoutMode: s.layoutMode,
        });
      },
      onFullscreen: async (enabled) => {
        try {
          if (enabled === true || (enabled === undefined && !document.fullscreenElement)) {
            await document.documentElement.requestFullscreen();
          } else if (enabled === false || (enabled === undefined && document.fullscreenElement)) {
            await document.exitFullscreen();
          }
        } catch (err) {
          emitEmbedEvent("error", { message: "Failed to toggle fullscreen" });
        }
      },
    });
    return cleanup;
  }, [roomId]);
  // Report gate transitions and join/leave to the embedding SDK.
  useEffect(() => {
    emitEmbedEvent("status", { gateStatus, roomId, message: gateMessage || undefined });
    if (gateStatus === GateStatus.ERROR && gateMessage) {
      emitEmbedEvent("error", { message: gateMessage });
    }
  }, [gateStatus, gateMessage, roomId]);
  // Remote participants learn the meeting ended from the disconnect reason.
  useEffect(() => {
    if (exitReason === "ended") emitEmbedEvent("meeting-ended", { roomId });
  }, [exitReason, roomId]);
  useEffect(() => {
    if (isConnected && !wasConnectedRef.current) {
      wasConnectedRef.current = true;
      emitEmbedEvent("joined", { roomId });
    } else if (!isConnected && wasConnectedRef.current) {
      wasConnectedRef.current = false;
      emitEmbedEvent("left", { roomId });
    }
  }, [isConnected, roomId]);

  if (gateStatus === GateStatus.VERIFYING) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col items-center justify-center text-center animate-fade-in p-6 short:p-4">
        <div className="flex flex-col items-center">
          <Loader2 className="w-10 h-10 short:w-6 short:h-6 text-md-primary animate-spin mb-8 short:mb-4" />
          <h1 className="font-display text-4xl short:text-xl font-bold tracking-tight text-md-on-surface mb-3 short:mb-2">
            Checking your access...
          </h1>
          <p className="text-md-on-surface-variant text-base short:text-sm">
            Just a moment while we confirm access.
          </p>
        </div>
      </div>
    );
  }

  if (gateStatus === GateStatus.NO_ACCESS) {
    return (
      <GateScreen
        eyebrow="Invite only"
        tone="error"
        icon={<Lock className="w-10 h-10 short:w-6 short:h-6" />}
        title="This door is locked"
        description="Your link is missing a valid access token. Ask the host for a fresh invite and you'll be right in."
      >
        <Link
          href="/"
          className="btn-press md-state-layer inline-flex items-center justify-center rounded-md-full border border-md-outline px-7 py-3 short:px-5 short:py-2 text-sm short:text-xs font-medium text-md-primary"
        >
          Go back home
        </Link>
      </GateScreen>
    );
  }

  if (gateStatus === GateStatus.ERROR) {
    return (
      <GateScreen
        eyebrow="Something went wrong"
        tone="error"
        icon={<Clock className="w-10 h-10 short:w-6 short:h-6" />}
        title="We couldn't get you in"
        description={gateMessage}
      >
        <button
          type="button"
          onClick={verifyToken}
          className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer"
        >
          <RefreshCw className="w-5 h-5 short:w-4 short:h-4" />
          Try again
        </button>
      </GateScreen>
    );
  }

  if (gateStatus === GateStatus.WAITING_HOST) {
    return (
      <GateScreen
        eyebrow="Almost there"
        icon={<Clock className="w-11 h-11 short:w-6 short:h-6" />}
        title="Waiting in the wings"
        description="The host hasn't opened the room yet. Stay here — you'll be let in the moment they start."
      >
        <div className="inline-flex items-center justify-center gap-2.5 short:gap-1.5 text-md-on-surface-variant text-sm short:text-xs">
          <Loader2 className="w-4 h-4 short:w-3 short:h-3 animate-spin" />
          Checking for the host...
        </div>
      </GateScreen>
    );
  }

  // Meet type: participant joining without token - show prejoin with name entry
  if (gateStatus === GateStatus.MEET_JOIN) {
    return <PreJoinScreen roomId={roomId} onJoin={handleMeetJoin} allowNameEdit />;
  }

  // Registered webinar: requires authentication
  if (gateStatus === GateStatus.WEBINAR_AUTH_REQUIRED) {
    return (
      <GateScreen
        eyebrow="Sign in required"
        icon={<LogIn className="w-11 h-11 short:w-6 short:h-6" />}
        title="Welcome to the webinar"
        description="This webinar requires you to sign in with your Google account before joining."
      >
        <button
          type="button"
          onClick={handleWebinarLogin}
          className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer"
        >
          <LogIn className="w-5 h-5 short:w-4 short:h-4" />
          Sign in with Google
        </button>
      </GateScreen>
    );
  }

  // Registered webinar: needs to register
  if (gateStatus === GateStatus.WEBINAR_REGISTER) {
    return (
      <GateScreen
        eyebrow="Registration required"
        icon={<UserPlus className="w-11 h-11 short:w-6 short:h-6" />}
        title="Register for this webinar"
        description="Please register below. The host will review your request and approve your access."
      >
        <div className="w-full space-y-4">
          <div className="text-left">
            <label className="text-sm text-md-on-surface-variant mb-1 block">Your Name</label>
            <input
              type="text"
              value={registrationName}
              onChange={(e) => setRegistrationName(e.target.value)}
              placeholder="Enter your name"
              className="w-full px-4 py-3 bg-md-surface-container border border-md-outline-variant rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/50 focus:outline-none focus:border-md-primary"
            />
          </div>
          {authUser && (
            <div className="text-left">
              <label className="text-sm text-md-on-surface-variant mb-1 block">
                Email (from your account)
              </label>
              <input
                type="email"
                value={authUser.email}
                readOnly
                className="w-full px-4 py-3 bg-md-surface-container-low border border-md-outline-variant rounded-lg text-md-on-surface-variant cursor-not-allowed"
              />
            </div>
          )}
          <button
            type="button"
            onClick={handleWebinarRegister}
            disabled={isRegistering || !registrationName.trim()}
            className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
          >
            {isRegistering && <Loader2 className="w-5 h-5 short:w-4 short:h-4 animate-spin" />}
            {isRegistering ? "Registering..." : "Register"}
          </button>
        </div>
      </GateScreen>
    );
  }

  // Registered webinar: pending approval
  if (gateStatus === GateStatus.WEBINAR_PENDING) {
    return (
      <GateScreen
        eyebrow="Registration submitted"
        icon={<Clock className="w-11 h-11 short:w-6 short:h-6" />}
        title="Waiting for approval"
        description="Your registration is pending. The host will review and approve your access shortly."
      >
        <button
          type="button"
          onClick={checkRegistrationStatus}
          disabled={isCheckingStatus}
          className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
        >
          {isCheckingStatus ? (
            <Loader2 className="w-5 h-5 short:w-4 short:h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-5 h-5 short:w-4 short:h-4" />
          )}
          {isCheckingStatus ? "Checking..." : "Check status"}
        </button>
        <p className="text-sm text-md-on-surface-variant mt-2">
          You can close this page and come back later. Your registration is saved.
        </p>
      </GateScreen>
    );
  }

  // Registered webinar: rejected
  if (gateStatus === GateStatus.WEBINAR_REJECTED) {
    return (
      <GateScreen
        eyebrow="Access denied"
        tone="error"
        icon={<XCircle className="w-11 h-11 short:w-6 short:h-6" />}
        title="Registration not approved"
        description="Unfortunately, the host did not approve your registration for this webinar."
      >
        <Link
          href="/"
          className="btn-press md-state-layer inline-flex items-center justify-center rounded-md-full border border-md-outline px-7 py-3 short:px-5 short:py-2 text-sm short:text-xs font-medium text-md-primary"
        >
          Go back home
        </Link>
      </GateScreen>
    );
  }

  // Phone registration
  if (gateStatus === GateStatus.WEBINAR_PHONE_REGISTER) {
    return (
      <GateScreen
        eyebrow="Phone verification"
        icon={<UserPlus className="w-11 h-11 short:w-6 short:h-6" />}
        title="Register with your phone"
        description={
          phoneStep === "phone"
            ? "Enter your mobile number to receive an OTP."
            : "Enter the OTP sent to your phone."
        }
      >
        <div className="w-full space-y-4">
          {phoneStep === "phone" ? (
            <>
              <div className="text-left">
                <label className="text-sm text-md-on-surface-variant mb-1 block">
                  Mobile Number
                </label>
                <div className="flex gap-2">
                  <span className="px-4 py-3 bg-md-surface-container-low border border-md-outline-variant rounded-lg text-md-on-surface-variant">
                    +91
                  </span>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="Enter 10-digit number"
                    className="flex-1 px-4 py-3 bg-md-surface-container border border-md-outline-variant rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/50 focus:outline-none focus:border-md-primary"
                    maxLength={10}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleSendOtp}
                disabled={isSendingOtp || phoneNumber.length !== 10}
                className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
              >
                {isSendingOtp && <Loader2 className="w-5 h-5 short:w-4 short:h-4 animate-spin" />}
                {isSendingOtp ? "Sending..." : "Send OTP"}
              </button>
            </>
          ) : (
            <>
              <div className="text-left">
                <label className="text-sm text-md-on-surface-variant mb-1 block">Your Name</label>
                <input
                  type="text"
                  value={phoneName}
                  onChange={(e) => setPhoneName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-4 py-3 bg-md-surface-container border border-md-outline-variant rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/50 focus:outline-none focus:border-md-primary"
                />
              </div>
              <div className="text-left">
                <label className="text-sm text-md-on-surface-variant mb-1 block">OTP</label>
                <input
                  type="text"
                  value={phoneOtp}
                  onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="Enter 4-digit OTP"
                  className="w-full px-4 py-3 bg-md-surface-container border border-md-outline-variant rounded-lg text-md-on-surface placeholder:text-md-on-surface-variant/50 focus:outline-none focus:border-md-primary tracking-widest text-center text-lg"
                  maxLength={4}
                />
              </div>
              <button
                type="button"
                onClick={handleVerifyOtp}
                disabled={isVerifyingOtp || phoneOtp.length !== 4 || !phoneName.trim()}
                className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
              >
                {isVerifyingOtp && <Loader2 className="w-5 h-5 short:w-4 short:h-4 animate-spin" />}
                {isVerifyingOtp ? "Verifying..." : "Verify & Register"}
              </button>
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setPhoneStep("phone");
                    setPhoneOtp("");
                  }}
                  className="text-md-primary hover:underline"
                >
                  Change number
                </button>
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={otpCooldown > 0 || isSendingOtp}
                  className="text-md-primary hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : "Resend OTP"}
                </button>
              </div>
            </>
          )}
        </div>
      </GateScreen>
    );
  }

  // Choose registration method
  if (gateStatus === GateStatus.WEBINAR_CHOOSE_METHOD) {
    return (
      <GateScreen
        eyebrow="Registration required"
        icon={<UserPlus className="w-11 h-11 short:w-6 short:h-6" />}
        title="Choose how to register"
        description="You can register with your Google account or verify with your phone number."
      >
        <div className="w-full space-y-3">
          <button
            type="button"
            onClick={handleWebinarLogin}
            className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer"
          >
            <LogIn className="w-5 h-5 short:w-4 short:h-4" />
            Continue with Google
          </button>
          <div className="flex items-center gap-3 text-md-on-surface-variant text-sm">
            <div className="flex-1 h-px bg-md-outline-variant" />
            <span>or</span>
            <div className="flex-1 h-px bg-md-outline-variant" />
          </div>
          <button
            type="button"
            onClick={() => setGateStatus(GateStatus.WEBINAR_PHONE_REGISTER)}
            className="btn-press md-state-layer inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 border border-md-outline px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium text-md-primary"
          >
            Register with Phone
          </button>
        </div>
      </GateScreen>
    );
  }

  // After leaving the room: show why, never the pre-join screen.
  if (exitReason) {
    const rejoin = (
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="btn-press inline-flex w-full items-center justify-center gap-2.5 short:gap-1.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 short:px-5 short:py-2.5 rounded-md-full text-lg short:text-sm font-medium cursor-pointer"
      >
        <RefreshCw className="w-5 h-5 short:w-4 short:h-4" />
        Rejoin
      </button>
    );
    const screens = {
      ended: {
        eyebrow: "Meeting ended",
        icon: <CheckCircle2 className="w-10 h-10 short:w-6 short:h-6" />,
        title: "That's a wrap",
        description: "This meeting has been ended for everyone. Thanks for joining.",
        tone: "primary" as const,
        action: null,
      },
      removed: {
        eyebrow: "Removed",
        icon: <UserX className="w-10 h-10 short:w-6 short:h-6" />,
        title: "You were removed from this meeting",
        description: "A host or co-host removed you from the room.",
        tone: "error" as const,
        action: null,
      },
      left: {
        eyebrow: "You left",
        icon: <LogOut className="w-10 h-10 short:w-6 short:h-6" />,
        title: "You left the meeting",
        description: "Left by mistake? You can jump back in while the meeting is still running.",
        tone: "primary" as const,
        action: rejoin,
      },
      lost: {
        eyebrow: "Connection lost",
        icon: <WifiOff className="w-10 h-10 short:w-6 short:h-6" />,
        title: "You got disconnected",
        description:
          "We couldn't keep your connection to the meeting. Check your network and rejoin.",
        tone: "error" as const,
        action: rejoin,
      },
    };
    const screen = screens[exitReason];
    return (
      <GateScreen
        eyebrow={screen.eyebrow}
        tone={screen.tone}
        icon={screen.icon}
        title={screen.title}
        description={screen.description}
      >
        {screen.action}
      </GateScreen>
    );
  }

  if (hasEntered) {
    if (isConnecting && !isConnected) {
      return (
        <div className="min-h-screen bg-md-surface flex flex-col items-center justify-center text-center animate-fade-in p-4">
          <Loader2 className="w-12 h-12 short:w-8 short:h-8 text-md-primary animate-spin mb-4 short:mb-2" />
          <h3 className="text-xl short:text-base font-bold text-md-on-surface mb-2 short:mb-1">
            Connecting to Room
          </h3>
          <p className="text-md-on-surface-variant text-sm short:text-xs">
            Securing your peer connection...
          </p>
        </div>
      );
    }

    if (isConnected && room) {
      return <ConferenceRoom room={room} />;
    }
  }

  // Render the pre-join preview screen by default
  if (isRoomAdmin) {
    const noun = meetDetails?.type === "webinar" ? "webinar" : "meeting";
    return (
      <PreJoinScreen
        roomId={roomId}
        userName={username}
        isSubmitting={isStarting}
        submitLabel={
          hostNeedsStart ? (isStarting ? `Starting ${noun}...` : `Start ${noun}`) : `Join ${noun}`
        }
        submitHint={
          hostNeedsStart
            ? meetDetails?.isRecording
              ? "Opens the room for everyone and starts the recording"
              : "Opens the room so your guests can join"
            : `Your ${noun} is live. You'll rejoin as host.`
        }
        onJoin={async () => {
          if (hostNeedsStart && !(await handleStartMeeting())) return;
          await handleJoin();
        }}
      />
    );
  }

  return <PreJoinScreen roomId={roomId} onJoin={handleJoin} userName={username} />;
}
