"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Globe, Loader2, Plus, Radio, ShieldCheck, Check } from "lucide-react";
import { toast } from "sonner";
import { Session } from "@/lib/auth";
import SessionList, { MeetHistoryItem } from "@/components/dashboard/SessionList";
import { Modal, Notice, PageHeader, buttonStyles } from "@/components/dashboard/ui";

interface WebinarsTabProps {
  session: Session;
}

type JoinType = "anonymous" | "registered";
type RegistrationMethod = "google" | "phone" | "either";

const JOIN_OPTIONS: {
  value: JoinType;
  title: string;
  description: string;
  icon: typeof Globe;
}[] = [
  {
    value: "anonymous",
    title: "Anyone with the link",
    description: "People enter their name and join. Best for open sessions.",
    icon: Globe,
  },
  {
    value: "registered",
    title: "Approval required",
    description: "People register first and you choose who gets in.",
    icon: ShieldCheck,
  },
];

const METHOD_OPTIONS: { value: RegistrationMethod; label: string }[] = [
  { value: "google", label: "Google" },
  { value: "phone", label: "Phone OTP" },
  { value: "either", label: "Either" },
];

export default function WebinarsTab({ session }: WebinarsTabProps) {
  const router = useRouter();
  const [webinars, setWebinars] = useState<MeetHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [joinType, setJoinType] = useState<JoinType>("anonymous");
  const [registrationMethod, setRegistrationMethod] = useState<RegistrationMethod>("google");

  const fetchWebinars = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard/meets?type=webinar");
      const data = await response.json();
      if (data.success && data.data?.meets) {
        setWebinars(data.data.meets);
      }
    } catch (error) {
      console.error("Failed to fetch webinars:", error);
      toast.error("Couldn't load your webinars. Refresh the page to try again.");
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
        throw new Error(data.error || data.message || "Couldn't create the webinar");
      }
      router.push(`/dashboard/meets/${data.data.roomId}`);
      // Re-read the session so the header shows the coin that was just spent.
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create the webinar");
      setIsCreating(false);
    }
  };

  const handleEndMeet = async (meetCode: string) => {
    try {
      const response = await fetch(`/api/dashboard/meets/${meetCode}/end`, { method: "POST" });
      const data = await response.json();
      if (!data.success) throw new Error(data.message || "Couldn't end the webinar");
      toast.success("Webinar ended");
      void fetchWebinars();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't end the webinar");
      throw error;
    }
  };

  const noCoins = (session.user.wallet?.coins ?? 0) < 1;

  const createButton = (
    <button onClick={openModal} disabled={noCoins} className={buttonStyles.primary}>
      <Plus className="w-4 h-4" />
      New webinar
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Webinars"
        description="Hosts and panelists present while the audience watches, chats and reacts."
        actions={isLoading || webinars.length > 0 ? createButton : undefined}
      />

      {noCoins && (
        <Notice>You need at least 1 coin to create a webinar. Contact support to add coins.</Notice>
      )}

      <SessionList
        sessions={webinars}
        isLoading={isLoading}
        noun="webinar"
        emptyIcon={Radio}
        emptyDescription="Create a webinar, choose who can get in, and share the link with your audience."
        emptyAction={noCoins ? undefined : createButton}
        onEnd={handleEndMeet}
      />

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="New webinar"
        description="Choose how your audience gets in. You can't change this after creating it."
        icon={Radio}
        dismissible={!isCreating}
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowModal(false)}
              disabled={isCreating}
              className={buttonStyles.secondary}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isCreating}
              className={buttonStyles.primary}
            >
              {isCreating && <Loader2 className="w-4 h-4 animate-spin" />}
              {isCreating ? "Creating webinar" : "Create webinar"}
            </button>
          </>
        }
      >
        <fieldset>
          <legend className="text-sm font-medium text-md-on-surface mb-2">Who can join</legend>
          <div className="grid gap-2.5">
            {JOIN_OPTIONS.map((option) => {
              const selected = joinType === option.value;
              const Icon = option.icon;
              return (
                <label
                  key={option.value}
                  className={`relative flex items-start gap-3 p-4 rounded-2xl border cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-md-primary ${
                    selected
                      ? "border-md-primary bg-md-primary/10"
                      : "border-md-outline-variant hover:bg-md-surface-container-high"
                  }`}
                >
                  <input
                    type="radio"
                    name="joinType"
                    value={option.value}
                    checked={selected}
                    onChange={() => setJoinType(option.value)}
                    className="sr-only"
                  />
                  <Icon
                    className={`w-5 h-5 mt-0.5 shrink-0 ${selected ? "text-md-primary" : "text-md-on-surface-variant"}`}
                  />
                  <span className="flex-1">
                    <span className="block font-medium text-md-on-surface">{option.title}</span>
                    <span className="block text-sm text-md-on-surface-variant">
                      {option.description}
                    </span>
                  </span>
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                      selected ? "bg-md-primary border-md-primary" : "border-md-outline"
                    }`}
                    aria-hidden
                  >
                    {selected && <Check className="w-3 h-3 text-md-on-primary" />}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {joinType === "registered" && (
          <fieldset className="mt-5 animate-fade-in">
            <legend className="text-sm font-medium text-md-on-surface mb-1">
              How people register
            </legend>
            <p className="text-xs text-md-on-surface-variant mb-2.5">
              Phone OTP accepts Indian (+91) mobile numbers.
            </p>
            <div className="inline-flex w-full rounded-full border border-md-outline-variant p-1 bg-md-surface-container-low">
              {METHOD_OPTIONS.map((option) => {
                const selected = registrationMethod === option.value;
                return (
                  <label
                    key={option.value}
                    className={`flex-1 text-center px-3 py-1.5 rounded-full text-sm font-medium cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-md-primary ${
                      selected
                        ? "bg-md-primary text-md-on-primary"
                        : "text-md-on-surface-variant hover:text-md-on-surface"
                    }`}
                  >
                    <input
                      type="radio"
                      name="registrationMethod"
                      value={option.value}
                      checked={selected}
                      onChange={() => setRegistrationMethod(option.value)}
                      className="sr-only"
                    />
                    {option.label}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
      </Modal>
    </div>
  );
}
