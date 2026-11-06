"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  Video,
  LogOut,
  Coins,
  Loader2,
  Copy,
  ExternalLink,
  CheckCircle,
  Square,
  Clock,
  Play,
  Radio,
  Users,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { Session } from "@/lib/auth";

interface DashboardClientProps {
  session: Session | null;
}

// Custom sign in - redirect to Google OAuth
const signIn = () => {
  window.location.href = "/api/v1/auth/google";
};

// Custom sign out
const signOut = async () => {
  await fetch("/api/v1/auth/signout", { method: "POST" });
  window.location.href = "/dashboard";
};

interface MeetResult {
  meetCode: string;
  roomId: string;
  type: "meet" | "webinar";
  startUrl: string;
  joinUrl: string;
  joinType?: "anonymous" | "registered";
  registrationMethod?: "google" | "phone" | "either";
}

/** What the session type is called in the UI. */
function sessionLabel(
  type: "meet" | "webinar",
  joinType?: string | null,
  registrationMethod?: string | null,
): string {
  if (type !== "webinar") return "Meet";
  if (joinType !== "registered") return "Webinar";
  const via =
    registrationMethod === "phone"
      ? "phone"
      : registrationMethod === "either"
        ? "Google or phone"
        : "Google";
  return `Webinar (${via} sign-up)`;
}

interface MeetHistoryItem {
  meetCode: string;
  roomId: string;
  type: "meet" | "webinar";
  joinType?: "anonymous" | "registered" | null;
  registrationMethod?: "google" | "phone" | "either" | null;
  status: "scheduled" | "active" | "ended";
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

const statusConfig = {
  scheduled: { label: "Scheduled", color: "bg-yellow-500/20 text-yellow-400", icon: Clock },
  active: { label: "Active", color: "bg-green-500/20 text-green-400", icon: Play },
  ended: {
    label: "Ended",
    color: "bg-md-outline-variant/30 text-md-on-surface-variant",
    icon: Square,
  },
};

function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export default function DashboardClient({ session }: DashboardClientProps) {
  const router = useRouter();
  const [isCreatingMeet, setIsCreatingMeet] = useState(false);
  const [isCreatingWebinar, setIsCreatingWebinar] = useState(false);
  const [createdMeet, setCreatedMeet] = useState<MeetResult | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [meets, setMeets] = useState<MeetHistoryItem[]>([]);
  const [isLoadingMeets, setIsLoadingMeets] = useState(false);
  const [endingMeetId, setEndingMeetId] = useState<string | null>(null);
  const [showWebinarModal, setShowWebinarModal] = useState(false);
  const [selectedJoinType, setSelectedJoinType] = useState<"anonymous" | "registered">("anonymous");
  const [selectedRegistrationMethod, setSelectedRegistrationMethod] = useState<
    "google" | "phone" | "either"
  >("google");

  // Fetch user's meets
  const fetchMeets = useCallback(async () => {
    if (!session?.user) return;
    setIsLoadingMeets(true);
    try {
      const response = await fetch("/api/dashboard/meets");
      const data = await response.json();
      if (data.success && data.data?.meets) {
        setMeets(data.data.meets);
      }
    } catch (error) {
      console.error("Failed to fetch meets:", error);
    } finally {
      setIsLoadingMeets(false);
    }
  }, [session?.user]);

  useEffect(() => {
    if (session?.user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchMeets();
    }
  }, [fetchMeets, session?.user]);

  // End a meet
  const handleEndMeet = async (meetCode: string) => {
    setEndingMeetId(meetCode);
    try {
      const response = await fetch(`/api/dashboard/meets/${meetCode}/end`, {
        method: "POST",
      });
      const data = await response.json();
      if (data.success) {
        toast.success("Meet ended successfully");
        fetchMeets(); // Refresh the list
      } else {
        throw new Error(data.message || "Failed to end meet");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to end meet");
    } finally {
      setEndingMeetId(null);
    }
  };

  const handleCreateSession = async (
    type: "meet" | "webinar",
    joinType?: "anonymous" | "registered",
    registrationMethod?: "google" | "phone" | "either",
  ) => {
    const isWebinar = type === "webinar";
    if (isWebinar) {
      setIsCreatingWebinar(true);
    } else {
      setIsCreatingMeet(true);
    }

    try {
      const response = await fetch("/api/dashboard/meets/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          joinType: isWebinar ? joinType : undefined,
          registrationMethod:
            isWebinar && joinType === "registered" ? registrationMethod : undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || `Failed to create ${type}`);
      }

      setCreatedMeet({
        ...data.data,
        joinType: isWebinar ? joinType : undefined,
        registrationMethod: isWebinar && joinType === "registered" ? registrationMethod : undefined,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      setShowWebinarModal(false);
      toast.success(`${isWebinar ? "Webinar" : "Meet"} created successfully!`);
      fetchMeets();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Failed to create ${type}`);
    } finally {
      if (isWebinar) {
        setIsCreatingWebinar(false);
      } else {
        setIsCreatingMeet(false);
      }
    }
  };

  const handleWebinarClick = () => {
    setSelectedJoinType("anonymous");
    setSelectedRegistrationMethod("google");
    setShowWebinarModal(true);
  };

  const handleCreateWebinar = () => {
    handleCreateSession("webinar", selectedJoinType, selectedRegistrationMethod);
  };

  // Esc on the "created" step goes back to the dashboard.
  useEffect(() => {
    if (!createdMeet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !showWebinarModal) setCreatedMeet(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createdMeet, showWebinarModal]);

  const copyToClipboard = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success("Copied to clipboard!");
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  // Not logged in - show login screen
  if (!session?.user) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col justify-center items-center p-6">
        <div className="text-center max-w-md">
          {/* Logo */}
          <div className="mb-8 w-20 h-20 mx-auto rounded-2xl bg-md-primary flex items-center justify-center shadow-lg shadow-md-primary/20">
            <Video className="w-10 h-10 text-md-on-primary" />
          </div>

          <h1 className="text-4xl font-bold text-md-on-surface mb-4">
            Shery<span className="text-md-primary">Meet</span> Dashboard
          </h1>
          <p className="text-md-on-surface-variant mb-8">
            Sign in to create instant video meetings
          </p>

          <button
            onClick={signIn}
            className="inline-flex items-center justify-center gap-3 w-full max-w-xs mx-auto px-6 py-4 bg-md-surface-container border border-md-outline-variant rounded-xl hover:bg-md-surface-container-high transition-colors"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span className="text-md-on-surface font-medium">Sign in with Google</span>
          </button>
        </div>
      </div>
    );
  }

  // Logged in - show dashboard
  return (
    <div className="min-h-screen bg-md-surface">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-md-outline-variant bg-md-surface/90 backdrop-blur">
        <div className="w-full px-3 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-md-primary flex items-center justify-center">
              <Video className="w-4 h-4 sm:w-5 sm:h-5 text-md-on-primary" />
            </div>
            <span className="text-lg sm:text-xl font-bold text-md-on-surface">
              Shery<span className="text-md-primary">Meet</span>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            {/* Wallet Balance */}
            <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-md-surface-container border border-md-outline-variant">
              <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-yellow-500" />
              <span className="text-xs sm:text-sm font-medium text-md-on-surface">
                {session.user.wallet?.coins ?? 0}
              </span>
            </div>

            {/* User Info */}
            <div className="flex items-center gap-2 sm:gap-3">
              {session.user.image && (
                <Image
                  src={session.user.image}
                  alt={session.user.name || "User"}
                  width={36}
                  height={36}
                  className="w-7 h-7 sm:w-9 sm:h-9 rounded-full"
                  unoptimized
                />
              )}
              <span className="text-sm text-md-on-surface-variant hidden md:inline">
                {session.user.name}
              </span>
            </div>

            <button
              onClick={signOut}
              className="p-1.5 sm:p-2 rounded-full hover:bg-md-surface-container-high transition-colors text-md-on-surface-variant"
              title="Sign out"
            >
              <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {!createdMeet && (
          <>
            <div className="text-center mb-6 sm:mb-10">
              <h1 className="text-2xl sm:text-3xl font-bold text-md-on-surface mb-1 sm:mb-2">
                Welcome back, {session.user.name?.split(" ")[0]}!
              </h1>
              <p className="text-sm sm:text-base text-md-on-surface-variant">
                Create instant video meetings with one click
              </p>
            </div>

            {/* Create Session Buttons */}
            <div className="flex flex-col sm:flex-row justify-center gap-3 sm:gap-4 mb-6 sm:mb-10">
              <button
                onClick={() => handleCreateSession("meet")}
                disabled={
                  isCreatingMeet || isCreatingWebinar || (session.user.wallet?.coins ?? 0) < 1
                }
                className="inline-flex items-center justify-center gap-2 sm:gap-3 px-6 sm:px-8 py-3 sm:py-4 bg-md-primary hover:bg-md-primary-hover text-md-on-primary rounded-full text-base sm:text-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCreatingMeet ? (
                  <>
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Video className="w-4 h-4 sm:w-5 sm:h-5" />
                    Create Meet
                  </>
                )}
              </button>

              <button
                onClick={handleWebinarClick}
                disabled={
                  isCreatingMeet || isCreatingWebinar || (session.user.wallet?.coins ?? 0) < 1
                }
                className="inline-flex items-center justify-center gap-2 sm:gap-3 px-6 sm:px-8 py-3 sm:py-4 bg-md-tertiary hover:opacity-90 text-md-on-tertiary rounded-full text-base sm:text-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Radio className="w-4 h-4 sm:w-5 sm:h-5" />
                Create Webinar
              </button>
            </div>
          </>
        )}

        {/* Webinar Creation Modal */}
        {showWebinarModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6 max-w-md w-full animate-fade-in">
              <h2 className="text-xl font-bold text-md-on-surface mb-2">Create Webinar</h2>
              <p className="text-sm text-md-on-surface-variant mb-6">
                Choose how participants will join your webinar
              </p>

              <div className="space-y-3 mb-6">
                {/* Anonymous Option */}
                <label
                  className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                    selectedJoinType === "anonymous"
                      ? "border-md-primary bg-md-primary/10"
                      : "border-md-outline-variant hover:bg-md-surface-container-high"
                  }`}
                >
                  <input
                    type="radio"
                    name="joinType"
                    value="anonymous"
                    checked={selectedJoinType === "anonymous"}
                    onChange={() => setSelectedJoinType("anonymous")}
                    className="mt-1 accent-md-primary"
                  />
                  <div>
                    <div className="font-medium text-md-on-surface">Anonymous Join</div>
                    <div className="text-sm text-md-on-surface-variant">
                      Anyone with the link can join by entering their name. No registration
                      required.
                    </div>
                  </div>
                </label>

                {/* Registered Option */}
                <label
                  className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                    selectedJoinType === "registered"
                      ? "border-md-primary bg-md-primary/10"
                      : "border-md-outline-variant hover:bg-md-surface-container-high"
                  }`}
                >
                  <input
                    type="radio"
                    name="joinType"
                    value="registered"
                    checked={selectedJoinType === "registered"}
                    onChange={() => setSelectedJoinType("registered")}
                    className="mt-1 accent-md-primary"
                  />
                  <div>
                    <div className="font-medium text-md-on-surface">Registration Required</div>
                    <div className="text-sm text-md-on-surface-variant">
                      Participants must register and you approve who can join.
                    </div>
                  </div>
                </label>

                {/* Registration Method Selection - only visible when registered is selected */}
                {selectedJoinType === "registered" && (
                  <div className="ml-6 mt-3 space-y-2 border-l-2 border-md-outline-variant pl-4">
                    <div className="text-sm font-medium text-md-on-surface mb-2">
                      Registration Method
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="registrationMethod"
                        value="google"
                        checked={selectedRegistrationMethod === "google"}
                        onChange={() => setSelectedRegistrationMethod("google")}
                        className="accent-md-primary"
                      />
                      <span className="text-sm text-md-on-surface">Google Sign-in only</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="registrationMethod"
                        value="phone"
                        checked={selectedRegistrationMethod === "phone"}
                        onChange={() => setSelectedRegistrationMethod("phone")}
                        className="accent-md-primary"
                      />
                      <span className="text-sm text-md-on-surface">Phone number only (OTP)</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="registrationMethod"
                        value="either"
                        checked={selectedRegistrationMethod === "either"}
                        onChange={() => setSelectedRegistrationMethod("either")}
                        className="accent-md-primary"
                      />
                      <span className="text-sm text-md-on-surface">Either (user chooses)</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowWebinarModal(false)}
                  className="flex-1 px-4 py-3 border border-md-outline-variant rounded-full text-md-on-surface font-medium hover:bg-md-surface-container-high transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateWebinar}
                  disabled={isCreatingWebinar}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 bg-md-tertiary text-md-on-tertiary rounded-full font-medium hover:opacity-90 transition-colors disabled:opacity-50"
                >
                  {isCreatingWebinar ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    "Create Webinar"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {(session.user.wallet?.coins ?? 0) < 1 && (
          <div className="text-center mb-8">
            <p className="text-md-error text-sm">
              You need at least 1 coin to create a meet. Contact support to add coins.
            </p>
          </div>
        )}

        {/* Created session: a focused step with a clear way back */}
        {createdMeet && (
          <section
            aria-labelledby="created-title"
            className="max-w-2xl mx-auto mb-8 sm:mb-10 animate-fade-in"
          >
            <button
              type="button"
              onClick={() => setCreatedMeet(null)}
              className="inline-flex items-center gap-1.5 -ml-2 mb-4 px-2 py-1.5 rounded-lg text-sm text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container focus-visible:outline-2 focus-visible:outline-md-primary transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to dashboard
            </button>

            <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
              <div className="p-5 sm:p-6">
                <div className="flex items-center gap-2 text-md-primary">
                  <CheckCircle className="w-5 h-5 shrink-0" />
                  <h2 id="created-title" className="text-lg sm:text-xl font-bold">
                    {sessionLabel(
                      createdMeet.type,
                      createdMeet.joinType,
                      createdMeet.registrationMethod,
                    )}{" "}
                    is ready
                  </h2>
                </div>
                <p className="mt-1 text-sm text-md-on-surface-variant">
                  Start it now, or share the participant link and start later.
                </p>

                <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
                  <a
                    href={createdMeet.startUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-md-primary hover:bg-md-primary-hover text-md-on-primary font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary"
                  >
                    <Play className="w-4 h-4" />
                    Start as host
                    <ExternalLink className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(createdMeet.startUrl, "startUrl")}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high transition-colors"
                  >
                    {copiedField === "startUrl" ? (
                      <CheckCircle className="w-4 h-4 text-md-primary" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    Copy host link
                  </button>
                </div>
              </div>

              <div className="border-t border-md-outline-variant bg-md-surface-container-low px-5 sm:px-6 py-4 space-y-4">
                <div>
                  <label
                    htmlFor="participant-link"
                    className="text-sm font-medium text-md-on-surface"
                  >
                    Participant link
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      id="participant-link"
                      type="text"
                      readOnly
                      value={createdMeet.joinUrl}
                      onFocus={(event) => event.currentTarget.select()}
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface truncate"
                    />
                    <button
                      type="button"
                      onClick={() => copyToClipboard(createdMeet.joinUrl, "joinUrl")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-md-secondary-container text-md-on-secondary-container text-sm font-medium hover:opacity-90 transition-opacity shrink-0"
                    >
                      {copiedField === "joinUrl" ? (
                        <CheckCircle className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      {copiedField === "joinUrl" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-md-on-surface-variant">
                    {createdMeet.joinType === "registered"
                      ? "People register with this link. Approve who joins from Manage in your sessions."
                      : "Anyone with this link can join after entering their name."}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-md-on-surface-variant">
                    Code{" "}
                    <code className="font-mono text-md-on-surface break-all">
                      {createdMeet.meetCode}
                    </code>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(createdMeet.meetCode, "meetCode")}
                    className="p-1.5 rounded-lg hover:bg-md-surface-container-high transition-colors shrink-0"
                    title="Copy code"
                    aria-label="Copy code"
                  >
                    {copiedField === "meetCode" ? (
                      <CheckCircle className="w-4 h-4 text-md-primary" />
                    ) : (
                      <Copy className="w-4 h-4 text-md-on-surface-variant" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Session History */}
        <div className={createdMeet ? "max-w-2xl mx-auto" : "mt-8 sm:mt-12"}>
          <h2 className="text-lg sm:text-xl font-bold text-md-on-surface mb-3 sm:mb-4">
            Your sessions
            {meets.length > 0 && (
              <span className="ml-2 text-sm font-medium text-md-on-surface-variant">
                {meets.length}
              </span>
            )}
          </h2>

          {isLoadingMeets ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-md-primary" />
            </div>
          ) : meets.length === 0 ? (
            <div className="text-center py-8 text-sm sm:text-base text-md-on-surface-variant">
              No sessions yet. Create a meet or webinar to get a link to share.
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-3">
              {meets.map((meet) => {
                const StatusIcon = statusConfig[meet.status].icon;
                const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
                const joinUrl = `${baseUrl}/meet/${meet.roomId}`;
                const isWebinar = meet.type === "webinar";
                const isNew = meet.roomId === createdMeet?.roomId;

                return (
                  <div
                    key={meet.roomId}
                    onClick={() => router.push(`/dashboard/meets/${meet.roomId}`)}
                    className={`bg-md-surface-container border rounded-xl p-3 sm:p-4 cursor-pointer hover:bg-md-surface-container-high transition-colors ${
                      isNew ? "border-md-primary" : "border-md-outline-variant"
                    }`}
                  >
                    {/* Mobile: Stack layout */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
                      {/* Top row on mobile: badges and code */}
                      <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-wrap">
                        {/* Type Badge */}
                        <div
                          className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium shrink-0 ${isWebinar ? "bg-md-tertiary/20 text-md-tertiary" : "bg-md-primary/20 text-md-primary"}`}
                        >
                          {isWebinar ? (
                            <Radio className="w-3 h-3" />
                          ) : (
                            <Video className="w-3 h-3" />
                          )}
                          <span>
                            {sessionLabel(meet.type, meet.joinType, meet.registrationMethod)}
                          </span>
                        </div>

                        {/* Status Badge */}
                        <div
                          className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${statusConfig[meet.status].color}`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          <span>{statusConfig[meet.status].label}</span>
                        </div>

                        {/* Meet Code - truncated on mobile */}
                        <code className="font-mono text-xs sm:text-sm text-md-on-surface truncate max-w-[120px] sm:max-w-none">
                          {meet.meetCode}
                        </code>

                        {/* Created Time - hidden on small screens */}
                        <span
                          className={`text-xs hidden md:inline ${isNew ? "text-md-primary font-medium" : "text-md-on-surface-variant"}`}
                        >
                          {isNew ? "Just created" : formatRelativeTime(meet.createdAt)}
                        </span>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        {/* Copy Join URL */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            copyToClipboard(joinUrl, `join-${meet.roomId}`);
                          }}
                          className="p-1.5 sm:p-2 hover:bg-md-surface-container-high rounded-lg transition-colors"
                          title="Copy join URL"
                        >
                          {copiedField === `join-${meet.roomId}` ? (
                            <CheckCircle className="w-4 h-4 text-md-primary" />
                          ) : (
                            <Copy className="w-4 h-4 text-md-on-surface-variant" />
                          )}
                        </button>

                        {/* Manage Registrations (only for registered webinars) */}
                        {isWebinar && meet.joinType === "registered" && meet.status !== "ended" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/dashboard/webinar/${meet.roomId}/registrations`);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs font-medium bg-md-tertiary/20 text-md-tertiary rounded-lg hover:bg-md-tertiary/30 transition-colors"
                          >
                            <Users className="w-3 h-3" />
                            <span className="hidden sm:inline">Manage</span>
                          </button>
                        )}

                        {/* End Meeting (only for active) */}
                        {meet.status === "active" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEndMeet(meet.meetCode);
                            }}
                            disabled={endingMeetId === meet.meetCode}
                            className="px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs font-medium bg-md-error-container text-md-on-error-container rounded-lg hover:opacity-80 transition-opacity disabled:opacity-50"
                          >
                            {endingMeetId === meet.meetCode ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              "End"
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
