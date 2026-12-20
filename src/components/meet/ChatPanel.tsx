"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { X, MessageSquare, Lock, MoreVertical, MessageSquareOff, Trash2 } from "lucide-react";
import { useChat } from "@/hooks/media-server/useChat";
import { Room, ConnectionState } from "livekit-client";
import { useMeetingStore } from "@/store/useMeetingStore";
import type { ChatRecipient } from "@/store/useMeetingStore";
import { isCoHostOrAbove, isHostRole } from "./participant-permissions";
import ChatLockControl from "./ChatLockControl";
import MeetChatComposer from "./MeetChatComposer";
import RichText from "@/components/compose/RichText";

// Formatting in meeting messages, readable on your own (filled) bubbles and on others'.
const MINE_TEXT = {
  mention: "rounded px-0.5 font-semibold underline decoration-white/50",
  code: "rounded bg-black/20 px-1 font-mono text-[12px]",
  link: "underline",
  list: "my-0.5 list-disc pl-4",
};
const THEIR_TEXT = {
  mention: "rounded bg-md-primary/20 px-0.5 font-semibold text-md-primary",
  code: "rounded bg-md-surface-container-highest px-1 font-mono text-[12px]",
  link: "text-md-primary underline",
  list: "my-0.5 list-disc pl-4",
};
import { toast } from "sonner";

interface ChatPanelProps {
  room: Room;
  onClose: () => void;
  isFullScreen?: boolean;
}

export default function ChatPanel({ room, onClose, isFullScreen = false }: ChatPanelProps) {
  const { sendMessage, messages, broadcastDeleteMessage } = useChat(room, undefined, false);
  const chatEnabled = useMeetingStore((state) => state.chatEnabled);
  const chatSlowModeSeconds = useMeetingStore((state) => state.chatSlowModeSeconds);
  const lastChatSentAt = useMeetingStore((state) => state.lastChatSentAt);
  const token = useMeetingStore((state) => state.token);
  const chatAudience = useMeetingStore((state) => state.chatAudience);
  // Hosts and co-hosts bypass chat lock and slow mode.
  const isHost = isCoHostOrAbove(room.localParticipant);
  const isAdmin = isCoHostOrAbove(room.localParticipant);
  const isChatBlocked = room.localParticipant.permissions?.canPublishData === false;
  const canCompose =
    (chatEnabled || isHost) && room.state === ConnectionState.Connected && !isChatBlocked;
  const [sending, setSending] = useState(false);
  const [inputText, setInputText] = useState("");
  // Hosts and co-hosts always send to everyone; others follow the host's setting.
  const recipient: ChatRecipient = isAdmin ? "everyone" : chatAudience;
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const canSend = canCompose && cooldownRemaining === 0;

  // Close menu when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
        setMenuPosition(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openMenuId]);

  const handleOpenMenu = useCallback(
    (msgId: string, buttonEl: HTMLButtonElement) => {
      if (openMenuId === msgId) {
        setOpenMenuId(null);
        setMenuPosition(null);
        return;
      }
      const rect = buttonEl.getBoundingClientRect();
      setMenuPosition({
        top: rect.bottom + 4,
        left: Math.min(rect.left, window.innerWidth - 160),
      });
      setOpenMenuId(msgId);
    },
    [openMenuId],
  );

  const handleToggleChatBlock = async (
    identity: string,
    name: string,
    currentlyBlocked: boolean,
  ) => {
    setOpenMenuId(null);
    setMenuPosition(null);
    try {
      const response = await fetch(
        `/api/server/${encodeURIComponent(room.name)}/participants/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ identity, block: !currentlyBlocked }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Failed to update");
      toast.success(currentlyBlocked ? `${name} unblocked from chat` : `${name} blocked from chat`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update chat permission");
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    setOpenMenuId(null);
    setMenuPosition(null);
    await broadcastDeleteMessage(messageId);
    toast.success("Message deleted for everyone");
  };

  // Same rule as removing someone: nobody blocks the host, and only the host
  // blocks a co-host.
  const canBlock = (identity: string): boolean => {
    const target = room.remoteParticipants.get(identity);
    if (!target || isHostRole(target)) return false;
    return isHostRole(room.localParticipant) || !isCoHostOrAbove(target);
  };

  // Check if a participant is chat blocked
  const isParticipantChatBlocked = (identity: string): boolean => {
    const participant = Array.from(room.remoteParticipants.values()).find(
      (p) => p.identity === identity,
    );
    return participant?.permissions?.canPublishData === false;
  };

  useEffect(() => {
    const update = () =>
      setCooldownRemaining(
        isHost
          ? 0
          : Math.max(
              0,
              Math.ceil((lastChatSentAt + chatSlowModeSeconds * 1000 - Date.now()) / 1000),
            ),
      );
    const initialTimer = setTimeout(update, 0);
    const interval = setInterval(update, 500);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [isHost, lastChatSentAt, chatSlowModeSeconds]);

  // Other people in the call, for @mentions.
  const mentionable = Array.from(room.remoteParticipants.values())
    .map((participant) => participant.name || participant.identity)
    .filter(Boolean);
  // Names to highlight in a message: anyone in the call written as @Name.
  const everyone = [...mentionable, room.localParticipant.name || ""].filter(Boolean);
  const mentionNamesFor = (text: string) => everyone.filter((name) => text.includes(`@${name}`));

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendNow();
  };
  const sendNow = async () => {
    if (!canSend || sending || !inputText.trim()) return;
    const text = inputText.trim();
    setSending(true);
    try {
      if (await sendMessage(text, recipient)) setInputText("");
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <div
      className={`${isFullScreen ? "w-full rounded-none" : "w-80 rounded-2xl"} h-full bg-md-surface-container-low border border-md-outline-variant/30 flex flex-col overflow-hidden relative z-20`}
    >
      {/* Header */}
      <div className="flex-shrink-0 px-4 py-3.5 border-b border-md-outline-variant/30 flex items-center justify-between bg-md-surface-container/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-md-primary/10 flex items-center justify-center">
            <MessageSquare className="w-4 h-4 text-md-primary" />
          </div>
          <div>
            <h4 className="font-semibold text-md-on-surface text-sm">Chat</h4>
            <p className="text-[10px] text-md-on-surface-variant">
              {messages.length} {messages.length === 1 ? "message" : "messages"}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center hover:bg-md-surface-variant/50 rounded-lg text-md-on-surface-variant hover:text-md-on-surface transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Admin Controls (Host & Co-host) */}
      {isAdmin && <ChatLockControl room={room} />}

      {/* Chat Disabled Notice */}
      {!chatEnabled && !isHost && (
        <div className="flex-shrink-0 mx-3 mt-3 p-3 rounded-xl bg-md-error-container/10 border border-md-error/20">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-md-error/10 flex items-center justify-center flex-shrink-0">
              <Lock className="w-4 h-4 text-md-error" />
            </div>
            <p className="text-xs text-md-on-surface-variant leading-relaxed">
              Chat is currently disabled by the host.
            </p>
          </div>
        </div>
      )}

      {/* Chat Blocked Notice */}
      {isChatBlocked && (
        <div className="flex-shrink-0 mx-3 mt-3 p-3 rounded-xl bg-md-error-container/10 border border-md-error/20">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-md-error/10 flex items-center justify-center flex-shrink-0">
              <MessageSquareOff className="w-4 h-4 text-md-error" />
            </div>
            <p className="text-xs text-md-on-surface-variant leading-relaxed">
              You have been blocked from chatting by the host.
            </p>
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-3 scrollbar-hidden">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <div className="w-14 h-14 rounded-2xl bg-md-surface-container flex items-center justify-center mb-3">
              <MessageSquare className="w-6 h-6 text-md-outline" />
            </div>
            <p className="text-sm font-medium text-md-on-surface mb-1">No messages yet</p>
            <p className="text-xs text-md-on-surface-variant">
              Start the conversation with everyone in this room.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.senderIdentity === room.localParticipant.identity;
            const showMenu = isAdmin && !isMe;
            return (
              <div
                key={msg.id}
                className={`group flex flex-col max-w-[85%] animate-message-in ${
                  isMe ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-[10px] text-md-on-surface-variant font-medium">
                    {isMe ? "You" : msg.senderName}
                  </span>
                  <span
                    className="text-[9px] text-md-on-surface-variant/50"
                    suppressHydrationWarning
                  >
                    {new Date(msg.timestamp).toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                {msg.recipient === "host" && (
                  <span className="mb-1.5 rounded-full border border-md-primary/20 bg-md-primary/10 px-2 py-0.5 text-[9px] font-medium text-md-primary">
                    {isMe ? "Private to hosts" : "Private message"}
                  </span>
                )}
                <div className="relative flex items-start gap-1">
                  <div
                    className={`px-3 py-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap ${
                      isMe
                        ? "bg-md-primary text-md-on-primary rounded-2xl rounded-br-md"
                        : "bg-md-surface-container border border-md-outline-variant/30 text-md-on-surface rounded-2xl rounded-bl-md"
                    }`}
                  >
                    <RichText
                      text={msg.text}
                      mentionNames={mentionNamesFor(msg.text)}
                      classes={isMe ? MINE_TEXT : THEIR_TEXT}
                    />
                  </div>
                  {showMenu && (
                    <button
                      onClick={(e) => handleOpenMenu(msg.id, e.currentTarget)}
                      aria-label={`Message actions for ${msg.senderName}`}
                      // Always visible on touch screens (no hover); hover/focus on desktop.
                      className="p-1 rounded hover:bg-md-surface-variant/50 text-md-on-surface-variant transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Input Area */}
      <form
        onSubmit={handleSend}
        className="flex-shrink-0 p-3 border-t border-md-outline-variant/30 bg-md-surface-container/30 space-y-2.5"
      >
        {!isAdmin && chatAudience === "host" && (
          <p className="text-[10px] text-md-on-surface-variant">
            The host has set messages to go to hosts only.
          </p>
        )}

        <MeetChatComposer
          value={inputText}
          onChange={setInputText}
          onSend={() => void sendNow()}
          people={mentionable}
          disabled={!canCompose || sending}
          canSend={canSend && !sending && !!inputText.trim()}
          placeholder={
            cooldownRemaining > 0
              ? `Wait ${cooldownRemaining}s...`
              : recipient === "host"
                ? "Private message to hosts..."
                : "Type a message..."
          }
          sendLabel={
            cooldownRemaining > 0
              ? `Wait ${cooldownRemaining} seconds`
              : recipient === "host"
                ? "Send to hosts"
                : "Send message"
          }
        />
      </form>

      {/* Dropdown menu rendered via portal */}
      {openMenuId &&
        menuPosition &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: menuPosition.top, left: menuPosition.left }}
            className="fixed z-[200] min-w-[140px] bg-md-surface-container-high border border-md-outline-variant/50 rounded-lg shadow-xl py-1 animate-fade-in"
          >
            {(() => {
              const msg = messages.find((m) => m.id === openMenuId);
              if (!msg) return null;
              const userIsBlocked = isParticipantChatBlocked(msg.senderIdentity);
              return (
                <>
                  {canBlock(msg.senderIdentity) && (
                    <button
                      onClick={() =>
                        handleToggleChatBlock(msg.senderIdentity, msg.senderName, userIsBlocked)
                      }
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs text-md-on-surface hover:bg-md-surface-variant/50 transition-colors"
                    >
                      {userIsBlocked ? (
                        <>
                          <MessageSquare className="w-3.5 h-3.5 text-md-tertiary" />
                          Unblock from chat
                        </>
                      ) : (
                        <>
                          <MessageSquareOff className="w-3.5 h-3.5 text-md-error" />
                          Block from chat
                        </>
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteMessage(msg.id)}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-md-on-surface hover:bg-md-surface-variant/50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-md-error" />
                    Delete message
                  </button>
                </>
              );
            })()}
          </div>,
          document.body,
        )}
    </div>
  );
}
