"use client";

import { Circle, MoreHorizontal, PictureInPicture2, Settings, Square, Users } from "lucide-react";
import MeetMenu, { MeetMenuItem } from "./MeetMenu";

// The control bar's ⋯ menu: recording for hosts and co-hosts, plus what doesn't need a button of its own.
export default function MoreMenu({
  canControlRecording,
  isRecording,
  isRecordingLoading,
  toggleRecording,
  onParticipants,
  participantsCount,
  onSettings,
  onPictureInPicture,
  noun,
  buttonClassName,
  badgeCount = 0,
}: {
  /** Hosts and co-hosts start and stop the recording. */
  canControlRecording: boolean;
  isRecording: boolean;
  isRecordingLoading: boolean;
  toggleRecording: () => void;
  /** Shown here only when the control bar has no room for the participants button (small screens). */
  onParticipants?: () => void;
  participantsCount?: number;
  onSettings: () => void;
  /** Where the browser supports it: the call in a small always-on-top window. */
  onPictureInPicture?: () => void;
  noun: string;
  buttonClassName: string;
  /** Shown on the ⋯ button, e.g. people waiting when Participants lives in this menu (small screens). */
  badgeCount?: number;
}) {
  const recordingHint = isRecordingLoading
    ? "Please wait…"
    : isRecording
      ? "Recording is on"
      : `Record this ${noun}`;
  return (
    <MeetMenu
      label="More options"
      placement="above"
      align="center"
      width={272}
      triggerClassName={`relative ${buttonClassName}`}
      trigger={
        <>
          <MoreHorizontal className="h-4 w-4 @3xl:h-5 @3xl:w-5" aria-hidden />
          {badgeCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-md-primary text-md-on-primary text-[10px] font-semibold flex items-center justify-center">
              {badgeCount}
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <>
          {canControlRecording && (
            <MeetMenuItem
              icon={
                isRecording ? (
                  <Square className="h-3.5 w-3.5 fill-current text-md-error" />
                ) : (
                  <Circle className="h-4 w-4 text-md-error" />
                )
              }
              label={isRecording ? "Stop recording" : "Start recording"}
              hint={recordingHint}
              disabled={isRecordingLoading}
              tone={isRecording ? "danger" : undefined}
              onClick={() => {
                close();
                toggleRecording();
              }}
            />
          )}
          {onParticipants && (
            <MeetMenuItem
              icon={<Users className="h-4 w-4" />}
              label="Participants"
              hint={participantsCount ? `${participantsCount} waiting` : undefined}
              onClick={() => {
                close();
                onParticipants();
              }}
            />
          )}
          {onPictureInPicture && (
            <MeetMenuItem
              icon={<PictureInPicture2 className="h-4 w-4" />}
              label="Picture-in-picture"
              hint="Keep the call on top of other tabs"
              onClick={() => {
                close();
                onPictureInPicture();
              }}
            />
          )}
          <MeetMenuItem
            icon={<Settings className="h-4 w-4" />}
            label="Settings"
            hint="Video, captions and sounds"
            onClick={() => {
              close();
              onSettings();
            }}
          />
        </>
      )}
    </MeetMenu>
  );
}
