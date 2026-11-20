"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Radio } from "lucide-react";
import { toast } from "sonner";
import { Session } from "@/lib/auth";
import SessionList, { MeetHistoryItem } from "@/components/dashboard/SessionList";

interface WebinarsTabProps {
  session: Session;
}

export default function WebinarsTab({ session }: WebinarsTabProps) {
  const router = useRouter();
  const [webinars, setWebinars] = useState<MeetHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [endingMeetId, setEndingMeetId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [joinType, setJoinType] = useState<"anonymous" | "registered">("anonymous");
  const [registrationMethod, setRegistrationMethod] = useState<"google" | "phone" | "either">(
    "google",
  );

  const fetchWebinars = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/dashboard/meets?type=webinar");
      const data = await response.json();
      if (data.success && data.data?.meets) {
        setWebinars(data.data.meets);
      }
    } catch (error) {
      console.error("Failed to fetch webinars:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchWebinars();
  }, [fetchWebinars]);

  const openModal = () => {
    setJoinType("anonymous");
    setRegistrationMethod("google");
    setShowModal(true);
  };

  const handleCreate = async () => {
    setIsCreating(true);
    try {
      const response = await fetch("/api/dashboard/meets/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "webinar",
          joinType,
          registrationMethod: joinType === "registered" ? registrationMethod : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to create webinar");
      }
      setShowModal(false);
      router.push(`/dashboard/meets/${data.data.roomId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create webinar");
      setIsCreating(false);
    }
  };

  const handleEndMeet = async (meetCode: string) => {
    setEndingMeetId(meetCode);
    try {
      const response = await fetch(`/api/dashboard/meets/${meetCode}/end`, { method: "POST" });
      const data = await response.json();
      if (data.success) {
        toast.success("Webinar ended successfully");
        fetchWebinars();
      } else {
        throw new Error(data.message || "Failed to end webinar");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to end webinar");
    } finally {
      setEndingMeetId(null);
    }
  };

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

  const noCoins = (session.user.wallet?.coins ?? 0) < 1;

  return (
    <div>
      <div className="flex items-center justify-between mb-4 sm:mb-6 gap-3 flex-wrap">
        <h2 className="text-lg sm:text-xl font-bold text-md-on-surface">
          Webinars
          {webinars.length > 0 && (
            <span className="ml-2 text-sm font-medium text-md-on-surface-variant">
              {webinars.length}
            </span>
          )}
        </h2>
        <button
          onClick={openModal}
          disabled={isCreating || noCoins}
          className="inline-flex items-center gap-2 px-4 py-2 bg-md-tertiary hover:opacity-90 text-md-on-tertiary rounded-full text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title={noCoins ? "You need at least 1 coin to create a webinar" : undefined}
        >
          <Plus className="w-4 h-4" />
          New Webinar
        </button>
      </div>

      {noCoins && (
        <p className="text-md-error text-sm mb-4">
          You need at least 1 coin to create a webinar. Contact support to add coins.
        </p>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6 max-w-md w-full animate-fade-in">
            <h2 className="text-xl font-bold text-md-on-surface mb-2">Create Webinar</h2>
            <p className="text-sm text-md-on-surface-variant mb-6">
              Choose how participants will join your webinar
            </p>

            <div className="space-y-3 mb-6">
              <label
                className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                  joinType === "anonymous"
                    ? "border-md-primary bg-md-primary/10"
                    : "border-md-outline-variant hover:bg-md-surface-container-high"
                }`}
              >
                <input
                  type="radio"
                  name="joinType"
                  value="anonymous"
                  checked={joinType === "anonymous"}
                  onChange={() => setJoinType("anonymous")}
                  className="mt-1 accent-md-primary"
                />
                <div>
                  <div className="font-medium text-md-on-surface">Anonymous Join</div>
                  <div className="text-sm text-md-on-surface-variant">
                    Anyone with the link can join by entering their name. No registration required.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                  joinType === "registered"
                    ? "border-md-primary bg-md-primary/10"
                    : "border-md-outline-variant hover:bg-md-surface-container-high"
                }`}
              >
                <input
                  type="radio"
                  name="joinType"
                  value="registered"
                  checked={joinType === "registered"}
                  onChange={() => setJoinType("registered")}
                  className="mt-1 accent-md-primary"
                />
                <div>
                  <div className="font-medium text-md-on-surface">Registration Required</div>
                  <div className="text-sm text-md-on-surface-variant">
                    Participants must register and you approve who can join.
                  </div>
                </div>
              </label>

              {joinType === "registered" && (
                <div className="ml-6 mt-3 space-y-2 border-l-2 border-md-outline-variant pl-4">
                  <div className="text-sm font-medium text-md-on-surface mb-2">
                    Registration Method
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="registrationMethod"
                      value="google"
                      checked={registrationMethod === "google"}
                      onChange={() => setRegistrationMethod("google")}
                      className="accent-md-primary"
                    />
                    <span className="text-sm text-md-on-surface">Google Sign-in only</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="registrationMethod"
                      value="phone"
                      checked={registrationMethod === "phone"}
                      onChange={() => setRegistrationMethod("phone")}
                      className="accent-md-primary"
                    />
                    <span className="text-sm text-md-on-surface">Phone number only (OTP)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="registrationMethod"
                      value="either"
                      checked={registrationMethod === "either"}
                      onChange={() => setRegistrationMethod("either")}
                      className="accent-md-primary"
                    />
                    <span className="text-sm text-md-on-surface">Either (user chooses)</span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 px-4 py-3 border border-md-outline-variant rounded-full text-md-on-surface font-medium hover:bg-md-surface-container-high transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={isCreating}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 bg-md-tertiary text-md-on-tertiary rounded-full font-medium hover:opacity-90 transition-colors disabled:opacity-50"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Radio className="w-4 h-4" />
                    Create Webinar
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <SessionList
        sessions={webinars}
        isLoading={isLoading}
        emptyMessage="No webinars yet. Create one to get a link to share."
        endingMeetId={endingMeetId}
        onEnd={handleEndMeet}
        copiedField={copiedField}
        onCopy={copyToClipboard}
      />
    </div>
  );
}
