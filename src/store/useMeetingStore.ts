import { create } from "zustand";

// Shape returned by GET /api/server/[sessionId]/details (dates arrive as ISO strings)
export type ChatRecipient = "everyone" | "host";
/** Why the local user is no longer in the room; drives the page shown after it. */
export type MeetingExitReason = "ended" | "removed" | "left" | "lost";

export enum StatusType {
  Scheduled = "scheduled",
  Active = "active",
  Ended = "ended",
}
interface PublicMeetDetails {
  roomId: string;
  roomCode: string;
  status: StatusType;
  type: string;
  joinType?: string | null;
  registrationMethod?: string | null;
  isRecording: boolean;
  isTranscription: boolean;
  hasPasscode: boolean;
  startedAt: Date | null;
  endedAt: Date | null;
  brandName?: string | null;
}
export interface ChatMessage {
  id: string;
  senderName: string;
  senderIdentity: string;
  text: string;
  recipient: ChatRecipient;
  timestamp: number;
}

interface MeetingState {
  // Local User Preferences
  username: string;
  email: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId: string;
  videoDeviceId: string;

  // Meeting Connection Info
  roomId: string;
  token: string;
  isConnecting: boolean;
  isConnected: boolean;
  error: string | null;
  meetDetails: PublicMeetDetails | null;

  // Active UI Controls
  isScreenSharing: boolean;
  isHandRaised: boolean;
  activeSidebar: "chat" | "participants" | "settings" | null;
  unreadChatCount: number;
  captionsEnabled: boolean;
  chatEnabled: boolean;
  setChatEnabled: (enabled: boolean) => void;
  chatSlowModeSeconds: number;
  setChatSlowModeSeconds: (seconds: number) => void;
  lastChatSentAt: number;
  setLastChatSentAt: (timestamp: number) => void;
  /** Host setting: participants and panelists may send reactions. */
  reactionsEnabled: boolean;
  setReactionsEnabled: (enabled: boolean) => void;
  /** Host setting: who participants' and panelists' messages go to. */
  chatAudience: ChatRecipient;
  setChatAudience: (audience: ChatRecipient) => void;

  // Set once the local user leaves the room (null while in it)
  exitReason: MeetingExitReason | null;
  setExitReason: (reason: MeetingExitReason | null) => void;

  // Layout Options
  layoutMode: "grid" | "spotlight" | "sidebar" | "presenter" | "content-first" | "pip";
  pinnedParticipantIds: string[];

  // Sync state from LiveKit events
  chatMessages: ChatMessage[];
  raisedHands: string[]; // List of participant identities who raised their hand
  transcriptions: Record<string, string>; // Maps participant identity -> current transcription text

  // Actions
  setUsername: (name: string) => void;
  setEmail: (email: string) => void;
  setAudioEnabled: (enabled: boolean) => void;
  setVideoEnabled: (enabled: boolean) => void;
  setAudioDeviceId: (id: string) => void;
  setVideoDeviceId: (id: string) => void;
  setMeetingInfo: (roomId: string, token: string) => void;
  setConnectionStatus: (connecting: boolean, connected: boolean, error?: string | null) => void;
  setMeetDetails: (details: PublicMeetDetails | null) => void;
  toggleScreenShare: (active?: boolean) => void;
  toggleHandRaise: (active?: boolean) => void;
  toggleSidebar: (panel: "chat" | "participants" | "settings" | null) => void;
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  /** `id` must be the same on every client (see useChat) so deletes apply everywhere. */
  addChatMessage: (msg: Omit<ChatMessage, "id" | "timestamp"> & { id?: string }) => void;
  deleteChatMessage: (messageId: string) => void;
  clearChat: () => void;
  addRaisedHand: (identity: string) => void;
  removeRaisedHand: (identity: string) => void;
  toggleCaptions: (active?: boolean) => void;
  setTranscription: (identity: string, text: string) => void;
  setLayoutMode: (
    mode: "grid" | "spotlight" | "sidebar" | "presenter" | "content-first" | "pip",
  ) => void;
  togglePinParticipant: (identity: string) => void;
  clearPins: () => void;
  resetMeetingStore: () => void;
}

export const useMeetingStore = create<MeetingState>((set) => ({
  // Local User Preferences defaults
  username: "",
  email: "",
  audioEnabled: true,
  videoEnabled: true,
  audioDeviceId: "",
  videoDeviceId: "",

  // Connection Info defaults
  roomId: "",
  token: "",
  isConnecting: false,
  isConnected: false,
  error: null,
  meetDetails: null,

  // Active UI Controls defaults
  isScreenSharing: false,
  isHandRaised: false,
  activeSidebar: null,
  unreadChatCount: 0,
  chatEnabled: true,
  setChatEnabled: (enabled) => set({ chatEnabled: enabled }),
  chatSlowModeSeconds: 0,
  setChatSlowModeSeconds: (seconds) => set({ chatSlowModeSeconds: seconds }),
  lastChatSentAt: 0,
  setLastChatSentAt: (timestamp) => set({ lastChatSentAt: timestamp }),
  reactionsEnabled: true,
  setReactionsEnabled: (enabled) => set({ reactionsEnabled: enabled }),
  chatAudience: "everyone",
  setChatAudience: (audience) => set({ chatAudience: audience }),
  captionsEnabled: false,

  exitReason: null,
  // The first reason wins: ending or leaving locally is recorded before the
  // disconnect event, which would otherwise report a generic reason.
  setExitReason: (reason) =>
    set((state) => ({ exitReason: reason === null ? null : (state.exitReason ?? reason) })),

  // Layout Options defaults
  layoutMode: "grid",
  pinnedParticipantIds: [],

  // Event sync states defaults
  chatMessages: [],
  raisedHands: [],
  transcriptions: {},

  // Actions
  setUsername: (name) => set({ username: name }),
  setEmail: (email) => set({ email }),
  setAudioEnabled: (enabled) => set({ audioEnabled: enabled }),
  setVideoEnabled: (enabled) => set({ videoEnabled: enabled }),
  setAudioDeviceId: (id) => set({ audioDeviceId: id }),
  setVideoDeviceId: (id) => set({ videoDeviceId: id }),
  // Chat is live only: someone who (re)joins sees messages sent from then on,
  // never history. Saved chat used to be restored from localStorage, which
  // also brought back messages a host deleted while that user was away.
  setMeetingInfo: (roomId, token) =>
    set(() => {
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(`chat_messages_${roomId}`); // left by older versions
        } catch {}
      }
      return { roomId, token, chatMessages: [], unreadChatCount: 0 };
    }),
  setConnectionStatus: (connecting, connected, error = null) =>
    set({ isConnecting: connecting, isConnected: connected, error }),
  setMeetDetails: (details) => set({ meetDetails: details }),
  toggleScreenShare: (active) =>
    set((state) => ({ isScreenSharing: active !== undefined ? active : !state.isScreenSharing })),
  toggleHandRaise: (active) =>
    set((state) => ({ isHandRaised: active !== undefined ? active : !state.isHandRaised })),
  toggleSidebar: (panel) =>
    set((state) => {
      const nextPanel = state.activeSidebar === panel ? null : panel;
      return {
        activeSidebar: nextPanel,
        unreadChatCount: nextPanel === "chat" ? 0 : state.unreadChatCount,
      };
    }),
  toggleCamera: () => set((state) => ({ videoEnabled: !state.videoEnabled })),
  toggleMicrophone: () => set((state) => ({ audioEnabled: !state.audioEnabled })),
  addChatMessage: (msg) =>
    set((state) => {
      const newMsg: ChatMessage = {
        ...msg,
        id: msg.id ?? Math.random().toString(36).substring(2, 9),
        timestamp: Date.now(),
      };
      const newMessages = [...state.chatMessages, newMsg];
      return {
        chatMessages: newMessages,
        unreadChatCount: state.activeSidebar === "chat" ? 0 : state.unreadChatCount + 1,
      };
    }),
  deleteChatMessage: (messageId) =>
    set((state) => {
      const newMessages = state.chatMessages.filter((msg) => msg.id !== messageId);
      return { chatMessages: newMessages };
    }),
  clearChat: () => set({ chatMessages: [], unreadChatCount: 0 }),
  addRaisedHand: (identity) =>
    set((state) => ({
      raisedHands: state.raisedHands.includes(identity)
        ? state.raisedHands
        : [...state.raisedHands, identity],
    })),
  removeRaisedHand: (identity) =>
    set((state) => ({
      raisedHands: state.raisedHands.filter((id) => id !== identity),
    })),
  toggleCaptions: (active) =>
    set((state) => ({ captionsEnabled: active !== undefined ? active : !state.captionsEnabled })),
  setTranscription: (identity, text) =>
    set((state) => ({
      transcriptions: {
        ...state.transcriptions,
        [identity]: text,
      },
    })),
  setLayoutMode: (mode) => set({ layoutMode: mode }),
  togglePinParticipant: (identity) =>
    set((state) => ({
      pinnedParticipantIds: state.pinnedParticipantIds.includes(identity)
        ? state.pinnedParticipantIds.filter((id) => id !== identity)
        : [...state.pinnedParticipantIds, identity],
    })),
  clearPins: () => set({ pinnedParticipantIds: [] }),
  resetMeetingStore: () =>
    set({
      roomId: "",
      token: "",
      isConnecting: false,
      isConnected: false,
      error: null,
      meetDetails: null,
      isScreenSharing: false,
      isHandRaised: false,
      activeSidebar: null,
      unreadChatCount: 0,
      chatMessages: [],
      raisedHands: [],
      chatEnabled: true,
      chatSlowModeSeconds: 0,
      lastChatSentAt: 0,
      reactionsEnabled: true,
      chatAudience: "everyone",
      captionsEnabled: false,
      transcriptions: {},
      layoutMode: "grid",
      pinnedParticipantIds: [],
      exitReason: null,
    }),
}));
