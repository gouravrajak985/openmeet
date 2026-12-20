import React from "react";
import { LayoutItem } from "./types";

interface LayoutAnimatorProps {
  layout: LayoutItem;
  children: React.ReactNode;
  className?: string;
}

/**
 * Wraps dynamic video/screen tiles with hardware-accelerated absolute positions.
 * Animates coordinates and size changes smoothly using CSS GPU transitions (translate3d).
 */
const LayoutAnimator: React.FC<LayoutAnimatorProps> = ({ layout, children, className = "" }) => {
  const style: React.CSSProperties = {
    position: "absolute",
    top: 0,
    left: 0,
    width: `${layout.width}px`,
    height: `${layout.height}px`,
    transform: `translate3d(${layout.x}px, ${layout.y}px, 0)`,
    zIndex: layout.zIndex,
    // Tiles glide to their new place and size on the same curve and timing as the
    // side panel's slide (globals.css: panelIn, --ease-spring), so the panel and
    // the tiles move together.
    transition:
      "transform 0.36s var(--ease-spring), width 0.36s var(--ease-spring), height 0.36s var(--ease-spring)",
    willChange: "transform, width, height",
    boxSizing: "border-box",
    // padding: '4px', // Slight spacing between tiles for Google Meet look
  };

  return (
    <div style={style} className={`layout-animator-tile ${className}`}>
      {/* ParticipantTile handles its own rounded corners and overflow clipping */}
      <div className="w-full h-full relative">{children}</div>
    </div>
  );
};

export default React.memo(LayoutAnimator);
