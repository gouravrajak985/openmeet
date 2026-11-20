"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Loader2, Copy, CheckCircle, Trash2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/dashboard-format";
import {
  ConfirmDialog,
  EmptyState,
  ListSkeleton,
  Modal,
  Notice,
  PageHeader,
  buttonStyles,
} from "@/components/dashboard/ui";

interface ApiKeyItem {
  name: string;
  apiKey: string;
  allowedDomains: string[];
  allowRecording: boolean;
  allowTranscription: boolean;
  status: "active" | "suspended";
  rateLimit: number;
  burstLimit: number;
  dailyLimit: number;
  revoked: boolean;
  revokedAt: string | null;
  createdAt: string;
}

interface RevealedSecret {
  apiKey: string;
  secret: string;
  title: string;
}

const emptyForm = {
  name: "",
  domains: "",
  rateLimit: "",
  burstLimit: "",
  dailyLimit: "",
};

export default function ApiKeysTab() {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [isCreating, setIsCreating] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<RevealedSecret | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    apiKey: string;
    kind: "revoke" | "rotate";
  } | null>(null);
  const [isActing, setIsActing] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/dashboard/api-keys");
      const data = await res.json();
      if (data.success && data.data?.apiKeys) {
        setKeys(data.data.apiKeys);
      }
    } catch (error) {
      console.error("Failed to fetch API keys:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchKeys();
  }, [fetchKeys]);

  const copyToClipboard = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success("Copied");
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  const handleCreate = async () => {
    if (!form.name.trim()) {
      toast.error("Name is required");
      return;
    }
    setIsCreating(true);
    try {
      const allowedDomains = form.domains
        .split(/[,\n]/)
        .map((d) => d.trim())
        .filter(Boolean);

      const res = await fetch("/api/dashboard/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          allowedDomains,
          rateLimit: form.rateLimit ? Number(form.rateLimit) : undefined,
          burstLimit: form.burstLimit ? Number(form.burstLimit) : undefined,
          dailyLimit: form.dailyLimit ? Number(form.dailyLimit) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to create API key");
      }

      setShowCreateModal(false);
      setForm(emptyForm);
      setRevealedSecret({
        apiKey: data.data.apiKey,
        secret: data.data.clientSecret,
        title: "API key created",
      });
      fetchKeys();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create API key");
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (apiKey: string) => {
    setIsActing(true);
    try {
      const res = await fetch(`/api/dashboard/api-keys/${encodeURIComponent(apiKey)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to revoke API key");
      }
      toast.success("API key revoked");
      setConfirmAction(null);
      fetchKeys();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to revoke API key");
    } finally {
      setIsActing(false);
    }
  };

  const handleRotate = async (apiKey: string) => {
    setIsActing(true);
    try {
      const res = await fetch(`/api/dashboard/api-keys/${encodeURIComponent(apiKey)}/rotate`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to rotate API key secret");
      }
      setConfirmAction(null);
      setRevealedSecret({
        apiKey: data.data.apiKey,
        secret: data.data.clientSecret,
        title: "Secret rotated",
      });
      fetchKeys();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to rotate API key secret");
    } finally {
      setIsActing(false);
    }
  };

  const inputClass =
    "mt-1.5 w-full px-3 py-2 rounded-xl bg-md-surface-container-low border border-md-outline-variant text-sm text-md-on-surface placeholder:text-md-on-surface-variant/70 focus:outline-none focus:border-md-primary";

  const activeKeys = keys.filter((k) => !k.revoked);
  const revokedKeys = keys.filter((k) => k.revoked);

  const newKeyButton = (
    <button
      onClick={() => {
        setForm(emptyForm);
        setShowCreateModal(true);
      }}
      className={buttonStyles.primary}
    >
      <Plus className="w-4 h-4" />
      New API key
    </button>
  );

  const renderKey = (key: ApiKeyItem) => (
    <li
      key={key.apiKey}
      className={`px-4 sm:px-5 py-4 border-b border-md-outline-variant last:border-b-0 ${key.revoked ? "opacity-60" : ""}`}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-md-on-surface truncate">{key.name}</span>
            {key.revoked && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-md-surface-container-highest text-md-on-surface-variant">
                Revoked
              </span>
            )}
          </div>

          <div className="mt-2 inline-flex items-center gap-1 max-w-full rounded-lg bg-md-surface-container-low border border-md-outline-variant/60 pl-2.5 pr-1 py-0.5">
            <code className="text-xs font-mono text-md-on-surface-variant truncate">
              {key.apiKey}
            </code>
            <button
              onClick={() => copyToClipboard(key.apiKey, key.apiKey)}
              className="p-1.5 hover:bg-md-surface-container-high rounded-md transition-colors shrink-0"
              aria-label={`Copy API key ${key.name}`}
              title="Copy API key"
            >
              {copiedField === key.apiKey ? (
                <CheckCircle className="w-3.5 h-3.5 text-md-primary" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-md-on-surface-variant" />
              )}
            </button>
          </div>

          <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-1.5 text-xs">
            <div className="flex gap-1.5 min-w-0">
              <dt className="text-md-on-surface-variant shrink-0">Domains</dt>
              <dd className="text-md-on-surface truncate" title={key.allowedDomains.join(", ")}>
                {key.allowedDomains.length > 0 ? key.allowedDomains.join(", ") : "Any"}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-md-on-surface-variant shrink-0">Limits</dt>
              <dd className="text-md-on-surface tabular-nums">
                {key.rateLimit}/min · {key.burstLimit}/10s · {key.dailyLimit}/day
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-md-on-surface-variant shrink-0">Created</dt>
              <dd className="text-md-on-surface">{formatDateTime(key.createdAt)}</dd>
            </div>
            <div className="flex gap-1.5 sm:col-span-3">
              <dt className="text-md-on-surface-variant shrink-0">Permissions</dt>
              <dd className="text-md-on-surface">
                {[key.allowRecording && "Recording", key.allowTranscription && "Transcription"]
                  .filter(Boolean)
                  .join(", ") || "None"}
              </dd>
            </div>
          </dl>
        </div>

        {!key.revoked && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setConfirmAction({ apiKey: key.apiKey, kind: "rotate" })}
              className={buttonStyles.ghost}
            >
              <RefreshCw className="w-4 h-4" />
              Rotate secret
            </button>
            <button
              onClick={() => setConfirmAction({ apiKey: key.apiKey, kind: "revoke" })}
              className="inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium px-3 py-1.5 text-md-on-surface-variant hover:text-md-error hover:bg-md-error/10 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Revoke
            </button>
          </div>
        )}
      </div>
    </li>
  );

  return (
    <div>
      <PageHeader
        title="API keys"
        description="Let your backend create meetings and embed them in your product. Each key has its own domains and rate limits."
        actions={activeKeys.length > 0 ? newKeyButton : undefined}
      />

      {isLoading ? (
        <ListSkeleton rows={2} />
      ) : (
        <>
          {activeKeys.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title={revokedKeys.length > 0 ? "No active API keys" : "No API keys yet"}
              description="Create a key to call the SheryMeet API from your server. You'll see the secret once, right after creating it."
              action={newKeyButton}
            />
          ) : (
            <Notice tone="info">
              A key&apos;s settings can&apos;t be edited. To change domains, permissions or limits,
              create a new key and revoke the old one.
            </Notice>
          )}

          {activeKeys.length > 0 && (
            <ul className="rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
              {activeKeys.map(renderKey)}
            </ul>
          )}

          {revokedKeys.length > 0 && (
            <details className="mt-6 group">
              <summary className="cursor-pointer list-none inline-flex items-center gap-2 text-sm font-medium text-md-on-surface-variant hover:text-md-on-surface px-1">
                <span className="transition-transform group-open:rotate-90" aria-hidden>
                  ›
                </span>
                Revoked keys
                <span className="text-xs">{revokedKeys.length}</span>
              </summary>
              <ul className="mt-2 rounded-2xl border border-md-outline-variant bg-md-surface-container overflow-hidden">
                {revokedKeys.map(renderKey)}
              </ul>
            </details>
          )}
        </>
      )}

      {/* Create */}
      <Modal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="New API key"
        description="These settings are fixed once the key is created. Recording and transcription access need platform approval — contact support to enable them on a key."
        icon={KeyRound}
        dismissible={!isCreating}
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              disabled={isCreating}
              className={buttonStyles.secondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-api-key"
              disabled={isCreating || !form.name.trim()}
              className={buttonStyles.primary}
            >
              {isCreating && <Loader2 className="w-4 h-4 animate-spin" />}
              Create key
            </button>
          </>
        }
      >
        <form
          id="create-api-key"
          onSubmit={(e) => {
            e.preventDefault();
            handleCreate();
          }}
          className="space-y-5"
        >
          <div>
            <label htmlFor="key-name" className="text-sm font-medium text-md-on-surface">
              Name
            </label>
            <input
              id="key-name"
              type="text"
              data-autofocus
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Production backend"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="key-domains" className="text-sm font-medium text-md-on-surface">
              Allowed domains
            </label>
            <textarea
              id="key-domains"
              value={form.domains}
              onChange={(e) => setForm({ ...form, domains: e.target.value })}
              placeholder="example.com, app.example.com"
              rows={2}
              aria-describedby="key-domains-hint"
              className={`${inputClass} resize-none`}
            />
            <p id="key-domains-hint" className="mt-1 text-xs text-md-on-surface-variant">
              Separate with commas or new lines. Leave blank to allow any domain.
            </p>
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-md-on-surface">Rate limits</legend>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              Leave blank to use the defaults shown.
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  ["rateLimit", "Per minute", "100"],
                  ["burstLimit", "Per 10 seconds", "20"],
                  ["dailyLimit", "Per day", "50000"],
                ] as const
              ).map(([field, label, placeholder]) => (
                <label key={field} className="block">
                  <span className="text-xs text-md-on-surface-variant">{label}</span>
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={form[field]}
                    onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                    placeholder={placeholder}
                    className={`${inputClass} mt-1 tabular-nums`}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      </Modal>

      {/* One-time secret reveal */}
      <Modal
        open={revealedSecret !== null}
        onClose={() => setRevealedSecret(null)}
        title={revealedSecret?.title ?? ""}
        description="Copy the secret now and store it somewhere safe. It won't be shown again."
        icon={CheckCircle}
        dismissible={false}
        footer={
          <button
            type="button"
            onClick={() => setRevealedSecret(null)}
            className={buttonStyles.primary}
          >
            I&apos;ve saved the secret
          </button>
        }
      >
        {revealedSecret && (
          <div className="space-y-4">
            {(
              [
                ["API key", revealedSecret.apiKey, "reveal-key"],
                ["Secret", revealedSecret.secret, "reveal-secret"],
              ] as const
            ).map(([label, value, field]) => (
              <div key={field}>
                <p className="text-xs font-medium text-md-on-surface-variant">{label}</p>
                <div className="mt-1 flex items-center gap-1.5 rounded-xl bg-md-surface-container-low border border-md-outline-variant pl-3 pr-1 py-1">
                  <input
                    readOnly
                    value={value}
                    aria-label={label}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 bg-transparent font-mono text-sm text-md-on-surface truncate focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => copyToClipboard(value, field)}
                    className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors shrink-0"
                    aria-label={`Copy ${label}`}
                  >
                    {copiedField === field ? (
                      <CheckCircle className="w-4 h-4 text-md-primary" />
                    ) : (
                      <Copy className="w-4 h-4 text-md-on-surface-variant" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Revoke / rotate */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction?.kind === "rotate" ? "Rotate this secret?" : "Revoke this key?"}
        description={
          confirmAction?.kind === "rotate"
            ? "The current secret stops working immediately. Update your integration with the new secret right after."
            : "Any integration using this key stops working immediately. This can't be undone."
        }
        confirmLabel={confirmAction?.kind === "rotate" ? "Rotate secret" : "Revoke key"}
        isPending={isActing}
        onConfirm={() =>
          confirmAction &&
          (confirmAction.kind === "revoke"
            ? handleRevoke(confirmAction.apiKey)
            : handleRotate(confirmAction.apiKey))
        }
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
