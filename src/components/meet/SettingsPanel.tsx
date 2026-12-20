"use client";

import React from "react";
import { X, Settings, Subtitles, Check } from "lucide-react";
import { Room } from "livekit-client";
import { useMeetingStore } from "@/store/useMeetingStore";
import { toast } from "sonner";

// Captions and preferences. The layout picker is in the room's top bar; recording and leaving are in
// the control bar (More menu and Leave button).
interface SettingsPanelProps {
  room: Room;
  onClose: () => void;
  isFullScreen?: boolean;
}

export default function SettingsPanel({ onClose, isFullScreen = false }: SettingsPanelProps) {
  const { captionsEnabled, toggleCaptions, meetDetails } = useMeetingStore();

  const transcriptionAllowed = meetDetails?.isTranscription === true;

  return (
    <div
      className={`${isFullScreen ? "w-full rounded-none" : "w-80 rounded-2xl"} h-full bg-md-surface-container-low border border-md-outline-variant/30 flex flex-col overflow-hidden relative z-20`}
    >
      {/* Header */}
      <div className="flex-shrink-0 px-4 py-3.5 border-b border-md-outline-variant/30 flex items-center justify-between bg-md-surface-container/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-md-primary/10 flex items-center justify-center">
            <Settings className="w-4 h-4 text-md-primary" />
          </div>
          <div>
            <h4 className="font-semibold text-md-on-surface text-sm">Settings</h4>
            <p className="text-[10px] text-md-on-surface-variant">Captions & preferences</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center hover:bg-md-surface-variant/50 rounded-lg text-md-on-surface-variant hover:text-md-on-surface transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto scrollbar-hidden">
        {/* Captions Section */}
        <div className="px-3 py-4">
          <span className="px-1 text-[10px] font-semibold text-md-on-surface-variant uppercase tracking-wide">
            Accessibility
          </span>
          <button
            onClick={() => {
              if (!transcriptionAllowed) return;
              toggleCaptions();
              toast.success(captionsEnabled ? "Captions off" : "Captions on");
            }}
            disabled={!transcriptionAllowed}
            className={`mt-2 w-full flex items-center justify-between p-3 rounded-xl transition-colors ${
              !transcriptionAllowed
                ? "opacity-50 cursor-not-allowed bg-md-surface-container border border-md-outline-variant/30"
                : captionsEnabled
                  ? "bg-md-primary/10 border border-md-primary/30"
                  : "bg-md-surface-container border border-md-outline-variant/30 hover:border-md-outline-variant/60"
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  captionsEnabled ? "bg-md-primary/20" : "bg-md-surface-variant/50"
                }`}
              >
                <Subtitles
                  className={`w-4 h-4 ${captionsEnabled ? "text-md-primary" : "text-md-on-surface-variant"}`}
                />
              </div>
              <div className="text-left">
                <p className="text-sm font-medium text-md-on-surface">Live Captions</p>
                <p className="text-[10px] text-md-on-surface-variant">
                  {!transcriptionAllowed ? "Not available" : "Auto-transcribe speech"}
                </p>
              </div>
            </div>
            {transcriptionAllowed && (
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center ${
                  captionsEnabled ? "bg-md-primary" : "bg-md-surface-variant"
                }`}
              >
                {captionsEnabled && <Check className="w-3 h-3 text-md-on-primary" />}
              </div>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
