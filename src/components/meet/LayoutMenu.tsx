"use client";

import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useMeetingStore } from "@/store/useMeetingStore";
import { layoutOptionsFor } from "./layout/layoutOptions";
import { effectiveLayoutMode } from "./layout/types";
import MeetMenu, { MeetMenuItem } from "./MeetMenu";

// The stage layout picker, at the top right of the room. Webinars offer only Presenter and Spotlight.
export default function LayoutMenu() {
  const selectedMode = useMeetingStore((state) => state.layoutMode);
  const setLayoutMode = useMeetingStore((state) => state.setLayoutMode);
  const isWebinar = useMeetingStore((state) => state.meetDetails?.type === "webinar");
  const layoutMode = effectiveLayoutMode(selectedMode, isWebinar);
  const options = layoutOptionsFor(isWebinar);
  const current = options.find((option) => option.mode === layoutMode) ?? options[0];
  const Icon = current.icon;
  return (
    <MeetMenu
      label="Layout"
      align="end"
      width={260}
      triggerClassName="control-btn flex items-center gap-2 rounded-full border border-transparent px-3.5 py-2.5 text-sm font-medium text-md-on-surface-variant hover:border-md-outline-variant hover:bg-md-surface-container hover:text-md-on-surface"
      trigger={
        <>
          <Icon className="h-4 w-4" aria-hidden />
          <span className="hidden md:inline">{current.label}</span>
          <ChevronDown className="h-4 w-4" aria-hidden />
        </>
      }
    >
      {(close) =>
        options.map((option) => {
          const OptionIcon = option.icon;
          return (
            <MeetMenuItem
              key={option.mode}
              icon={<OptionIcon className="h-4 w-4" />}
              label={option.label}
              hint={option.hint}
              selected={option.mode === layoutMode}
              onClick={() => {
                setLayoutMode(option.mode);
                toast.success(`${option.label} view`);
                close();
              }}
            />
          );
        })
      }
    </MeetMenu>
  );
}
