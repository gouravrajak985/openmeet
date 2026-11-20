"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, X, type LucideIcon } from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

export const buttonStyles = {
  primary: `${buttonBase} px-4 py-2 bg-md-primary text-md-on-primary hover:bg-md-primary-hover`,
  secondary: `${buttonBase} px-4 py-2 border border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high`,
  danger: `${buttonBase} px-4 py-2 bg-md-error text-md-on-error hover:bg-md-error/90`,
  dangerSoft: `${buttonBase} px-4 py-2 border border-md-error/40 text-md-error hover:bg-md-error/10`,
  ghost: `${buttonBase} px-3 py-1.5 text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container-high`,
  icon: "inline-flex items-center justify-center w-9 h-9 rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container-high transition-colors disabled:opacity-50",
} as const;

/* -------------------------------------------------------------------------- */
/* Page header                                                                */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-md-on-surface">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-md-on-surface-variant max-w-xl">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Status badge                                                               */
/* -------------------------------------------------------------------------- */

export type SessionStatus = "scheduled" | "active" | "ended";

const sessionStatusStyle: Record<SessionStatus, { label: string; className: string; dot: string }> =
  {
    active: {
      label: "Live",
      className: "bg-md-tertiary/15 text-md-tertiary",
      dot: "bg-md-tertiary animate-pulse",
    },
    scheduled: {
      label: "Not started",
      className: "bg-md-primary/15 text-md-primary",
      dot: "bg-md-primary",
    },
    ended: {
      label: "Ended",
      className: "bg-md-surface-container-highest text-md-on-surface-variant",
      dot: "bg-md-outline",
    },
  };

export function StatusBadge({ status }: { status: SessionStatus }) {
  const style = sessionStatusStyle[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${style.className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} aria-hidden />
      {style.label}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Empty, loading and notice states                                           */
/* -------------------------------------------------------------------------- */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center text-center px-6 py-14 rounded-2xl border border-dashed border-md-outline-variant">
      <div className="w-12 h-12 rounded-2xl bg-md-surface-container-high flex items-center justify-center mb-4">
        <Icon className="w-6 h-6 text-md-on-surface-variant" />
      </div>
      <h3 className="text-base font-semibold text-md-on-surface">{title}</h3>
      <p className="mt-1 text-sm text-md-on-surface-variant max-w-sm">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      className="rounded-2xl border border-md-outline-variant overflow-hidden"
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 px-4 py-4 border-b border-md-outline-variant last:border-b-0"
        >
          <div className="h-5 w-16 rounded-full bg-md-surface-container-high animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-40 rounded bg-md-surface-container-high animate-pulse" />
            <div className="h-3 w-24 rounded bg-md-surface-container animate-pulse" />
          </div>
          <div className="h-8 w-8 rounded-full bg-md-surface-container-high animate-pulse" />
        </div>
      ))}
    </div>
  );
}

export function Notice({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "info";
  children: ReactNode;
}) {
  const toneClass =
    tone === "warning"
      ? "border-md-primary/40 bg-md-primary/10 text-md-on-surface"
      : "border-md-outline-variant bg-md-surface-container text-md-on-surface-variant";
  return (
    <div
      role={tone === "warning" ? "status" : undefined}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm mb-5 ${toneClass}`}
    >
      {tone === "warning" && <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-md-primary" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section heading inside a list                                              */
/* -------------------------------------------------------------------------- */

export function SectionLabel({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-md-on-surface mb-2 px-1">
      {children}
      {count !== undefined && (
        <span className="text-xs font-medium text-md-on-surface-variant">{count}</span>
      )}
    </h2>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md";
  /** Block Escape/backdrop close, e.g. while a request is in flight. */
  dismissible?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  icon: Icon,
  children,
  footer,
  size = "md",
  dismissible = true,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusable = panel?.querySelector<HTMLElement>(
      "[data-autofocus], input:not([readonly]), textarea, select, button:not([data-modal-close])",
    );
    (focusable ?? panel)?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissibleRef.current) {
        e.stopPropagation();
        onCloseRef.current();
      }
      if (e.key === "Tab" && panel) {
        const items = panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissible) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`w-full ${size === "sm" ? "sm:max-w-sm" : "sm:max-w-md"} max-h-[92vh] flex flex-col bg-md-surface-container border border-md-outline-variant rounded-t-3xl sm:rounded-3xl shadow-2xl animate-scale-in focus:outline-none`}
      >
        <div className="flex items-start gap-3 px-6 pt-6">
          {Icon && (
            <div className="w-10 h-10 rounded-xl bg-md-surface-container-high flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5 text-md-on-surface" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-md-on-surface">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm text-md-on-surface-variant">
                {description}
              </p>
            )}
          </div>
          {dismissible && (
            <button
              type="button"
              data-modal-close
              onClick={onClose}
              className={`${buttonStyles.icon} -mr-2 -mt-1`}
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        {children && <div className="px-6 pt-5 overflow-y-auto">{children}</div>}
        {footer && (
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-6 py-5 mt-1">
            {footer}
          </div>
        )}
        {!footer && <div className="h-6" />}
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Confirm dialog                                                             */
/* -------------------------------------------------------------------------- */

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  isPending = false,
  tone = "danger",
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  isPending?: boolean;
  tone?: "danger" | "default";
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      icon={tone === "danger" ? AlertTriangle : undefined}
      size="sm"
      dismissible={!isPending}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className={buttonStyles.secondary}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={tone === "danger" ? buttonStyles.danger : buttonStyles.primary}
          >
            {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Clipboard helper                                                           */
/* -------------------------------------------------------------------------- */

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
