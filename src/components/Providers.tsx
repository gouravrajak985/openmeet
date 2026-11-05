"use client";

import React from "react";
import { Toaster } from "sonner";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Toaster
        theme="dark"
        position="top-right"
        richColors
        closeButton
        toastOptions={{
          duration: 3000,
          // M3 snackbar: inverse surface, read from the theme tokens so
          // toasts follow any palette change.
          style: {
            background: "var(--color-md-surface-container-high)",
            color: "var(--color-md-on-surface)",
            border: "1px solid var(--color-md-outline-variant)",
            borderRadius: "var(--radius-md-xs)",
          },
        }}
      />
      {children}
    </>
  );
}
