import { Columns, Layers, LayoutGrid, Maximize2, Presentation, Tv2 } from "lucide-react";

import { type LayoutMode, WEBINAR_LAYOUT_MODES } from "./types";

// The stage layouts, offered in the room's Layout dropdown.
export const LAYOUT_OPTIONS: {
  mode: LayoutMode;
  label: string;
  hint: string;
  icon: typeof LayoutGrid;
}[] = [
  { mode: "grid", label: "Grid", hint: "Everyone the same size", icon: LayoutGrid },
  { mode: "spotlight", label: "Spotlight", hint: "The speaker fills the stage", icon: Maximize2 },
  { mode: "sidebar", label: "Sidebar", hint: "Speaker large, others beside", icon: Columns },
  {
    mode: "presenter",
    label: "Presenter",
    hint: "Shared screen with the presenter",
    icon: Presentation,
  },
  { mode: "content-first", label: "Content", hint: "Shared screen first", icon: Tv2 },
  { mode: "pip", label: "Picture in picture", hint: "Speaker with you in a corner", icon: Layers },
];

/** The layouts offered in a room: webinars get only Presenter and Spotlight. */
export function layoutOptionsFor(isWebinar: boolean) {
  return isWebinar
    ? LAYOUT_OPTIONS.filter((option) => WEBINAR_LAYOUT_MODES.includes(option.mode))
    : LAYOUT_OPTIONS;
}
