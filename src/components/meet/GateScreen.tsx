"use client";

import type React from "react";

// A full-page status screen before the meeting: a disc with an icon, a title, a line of text and actions.
export default function GateScreen({
  eyebrow,
  icon,
  title,
  description,
  tone = "primary",
  children,
}: {
  eyebrow?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  tone?: "primary" | "error";
  children?: React.ReactNode;
}) {
  const discTone =
    tone === "error"
      ? "bg-md-error-container text-md-on-error-container"
      : "bg-md-primary text-md-on-primary";
  const eyebrowTone = tone === "error" ? "text-md-error" : "text-md-primary";

  return (
    <div className="min-h-screen bg-md-surface flex flex-col justify-center items-center p-4 short:p-3 animate-fade-in">
      <div className="flex flex-col items-center text-center max-w-xl">
        {/* Status disc */}
        <div
          className={`w-[104px] h-[104px] short:w-[64px] short:h-[64px] rounded-full flex items-center justify-center mb-10 short:mb-4 ${discTone} [&>svg]:short:w-6 [&>svg]:short:h-6`}
        >
          {icon}
        </div>

        {eyebrow && (
          <p
            className={`mb-5 short:mb-2 text-[11px] short:text-[9px] font-semibold uppercase tracking-[0.28em] ${eyebrowTone}`}
          >
            {eyebrow}
          </p>
        )}

        <h1 className="font-display text-5xl md:text-6xl short:text-2xl font-bold tracking-tight text-md-on-surface mb-5 short:mb-2 text-balance">
          {title}
        </h1>

        <p className="text-lg short:text-sm text-md-on-surface-variant leading-relaxed mb-11 short:mb-4 max-w-md text-balance">
          {description}
        </p>

        <div className="w-full max-w-sm flex flex-col items-center gap-4 short:gap-2">
          {children}
        </div>
      </div>
    </div>
  );
}
