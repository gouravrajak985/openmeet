"use client";

import { useCallback, useEffect, useState } from "react";
import {
  KeyRound,
  Plus,
  Loader2,
  Copy,
  CheckCircle,
  Trash2,
  RefreshCw,
  X,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/dashboard-format";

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
  allowRecording: false,
  allowTranscription: false,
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
      toast.success("Copied to clipboard!");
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
          allowRecording: form.allowRecording,
          allowTranscription: form.allowTranscription,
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

  return (
    <div>
      <div className="flex items-center justify-between mb-4 sm:mb-6 gap-3 flex-wrap">
        <h2 className="text-lg sm:text-xl font-bold text-md-on-surface">
          API Keys
          {keys.length > 0 && (
            <span className="ml-2 text-sm font-medium text-md-on-surface-variant">
              {keys.length}
            </span>
          )}
        </h2>
        <button
          onClick={() => {
            setForm(emptyForm);
            setShowCreateModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-md-primary hover:bg-md-primary-hover text-md-on-primary rounded-full text-sm font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          New API Key
        </button>
      </div>

      <p className="text-xs text-md-on-surface-variant mb-4">
        Settings are fixed once a key is created. To change domains, permissions, or rate limits,
        revoke the key and create a new one.
      </p>

      {isLoading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-md-primary" />
        </div>
      ) : keys.length === 0 ? (
        <div className="text-center py-8 text-sm sm:text-base text-md-on-surface-variant">
          No API keys yet. Create one to integrate with the SheryMeet API.
        </div>
      ) : (
        <div className="space-y-2 sm:space-y-3">
          {keys.map((key) => (
            <div
              key={key.apiKey}
              className="bg-md-surface-container border border-md-outline-variant rounded-xl p-3 sm:p-4"
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1.5">
                    <span className="font-medium text-md-on-surface truncate">{key.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        key.revoked
                          ? "bg-md-outline-variant/30 text-md-on-surface-variant"
                          : "bg-green-500/20 text-green-400"
                      }`}
                    >
                      {key.revoked ? "Revoked" : "Active"}
                    </span>
                    {key.allowRecording && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-md-tertiary/20 text-md-tertiary">
                        Recording
                      </span>
                    )}
                    {key.allowTranscription && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-md-tertiary/20 text-md-tertiary">
                        Transcription
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 mb-1.5">
                    <code className="text-xs font-mono text-md-on-surface-variant truncate">
                      {key.apiKey}
                    </code>
                    <button
                      onClick={() => copyToClipboard(key.apiKey, key.apiKey)}
                      className="p-1 hover:bg-md-surface-container-high rounded-md transition-colors shrink-0"
                      title="Copy API key"
                    >
                      {copiedField === key.apiKey ? (
                        <CheckCircle className="w-3.5 h-3.5 text-md-primary" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-md-on-surface-variant" />
                      )}
                    </button>
                  </div>

                  <p className="text-xs text-md-on-surface-variant">
                    {key.allowedDomains.length > 0
                      ? `Domains: ${key.allowedDomains.join(", ")}`
                      : "No domain restriction"}
                    {" · "}
                    {key.rateLimit}/min, {key.burstLimit}/10s, {key.dailyLimit}/day
                    {" · "}
                    Created {formatDateTime(key.createdAt)}
                  </p>
                </div>

                {!key.revoked && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setConfirmAction({ apiKey: key.apiKey, kind: "rotate" })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-md-surface-container-high text-md-on-surface rounded-lg hover:bg-md-outline-variant/30 transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate
                    </button>
                    <button
                      onClick={() => setConfirmAction({ apiKey: key.apiKey, kind: "revoke" })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-md-error-container text-md-on-error-container rounded-lg hover:opacity-80 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6 max-w-md w-full max-h-[90vh] overflow-y-auto animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-md-on-surface flex items-center gap-2">
                <KeyRound className="w-5 h-5" />
                New API Key
              </h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1 hover:bg-md-surface-container-high rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-md-on-surface-variant" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-md-on-surface">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Production backend"
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface focus:outline-none focus:border-md-primary"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-md-on-surface">Allowed domains</label>
                <textarea
                  value={form.domains}
                  onChange={(e) => setForm({ ...form, domains: e.target.value })}
                  placeholder="example.com, app.example.com"
                  rows={2}
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface focus:outline-none focus:border-md-primary resize-none"
                />
                <p className="mt-1 text-xs text-md-on-surface-variant">
                  Comma separated. Leave blank to allow any domain.
                </p>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allowRecording}
                    onChange={(e) => setForm({ ...form, allowRecording: e.target.checked })}
                    className="accent-md-primary"
                  />
                  <span className="text-sm text-md-on-surface">Allow recording</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allowTranscription}
                    onChange={(e) => setForm({ ...form, allowTranscription: e.target.checked })}
                    className="accent-md-primary"
                  />
                  <span className="text-sm text-md-on-surface">Allow transcription</span>
                </label>
              </div>

              <div>
                <label className="text-sm font-medium text-md-on-surface">Rate limits</label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  <div>
                    <input
                      type="number"
                      min={1}
                      value={form.rateLimit}
                      onChange={(e) => setForm({ ...form, rateLimit: e.target.value })}
                      placeholder="100"
                      className="w-full px-2.5 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface focus:outline-none focus:border-md-primary"
                    />
                    <p className="mt-1 text-[11px] text-md-on-surface-variant">req/min</p>
                  </div>
                  <div>
                    <input
                      type="number"
                      min={1}
                      value={form.burstLimit}
                      onChange={(e) => setForm({ ...form, burstLimit: e.target.value })}
                      placeholder="20"
                      className="w-full px-2.5 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface focus:outline-none focus:border-md-primary"
                    />
                    <p className="mt-1 text-[11px] text-md-on-surface-variant">req/10s</p>
                  </div>
                  <div>
                    <input
                      type="number"
                      min={1}
                      value={form.dailyLimit}
                      onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })}
                      placeholder="50000"
                      className="w-full px-2.5 py-2 rounded-lg bg-md-surface border border-md-outline-variant text-sm text-md-on-surface focus:outline-none focus:border-md-primary"
                    />
                    <p className="mt-1 text-[11px] text-md-on-surface-variant">req/day</p>
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-md-on-surface-variant">
                  Leave blank to use the defaults shown as placeholders.
                </p>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowCreateModal(false)}
                className="flex-1 px-4 py-3 border border-md-outline-variant rounded-full text-md-on-surface font-medium hover:bg-md-surface-container-high transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={isCreating}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 bg-md-primary text-md-on-primary rounded-full font-medium hover:bg-md-primary-hover transition-colors disabled:opacity-50"
              >
                {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-time secret reveal */}
      {revealedSecret && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6 max-w-md w-full animate-fade-in">
            <div className="flex items-center gap-2 text-md-primary mb-2">
              <CheckCircle className="w-5 h-5" />
              <h2 className="text-lg font-bold text-md-on-surface">{revealedSecret.title}</h2>
            </div>
            <p className="text-sm text-md-error mb-4">
              Copy this secret now — it will not be shown again.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-md-on-surface-variant">API Key</label>
                <div className="mt-1 flex items-center gap-1.5 rounded-lg bg-md-surface-container-low border border-md-outline-variant/50 pl-3 pr-1 py-1">
                  <input
                    readOnly
                    value={revealedSecret.apiKey}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 bg-transparent text-sm text-md-on-surface truncate focus:outline-none"
                  />
                  <button
                    onClick={() => copyToClipboard(revealedSecret.apiKey, "reveal-key")}
                    className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors shrink-0"
                  >
                    {copiedField === "reveal-key" ? (
                      <CheckCircle className="w-4 h-4 text-md-primary" />
                    ) : (
                      <Copy className="w-4 h-4 text-md-on-surface-variant" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-md-on-surface-variant">Secret</label>
                <div className="mt-1 flex items-center gap-1.5 rounded-lg bg-md-surface-container-low border border-md-outline-variant/50 pl-3 pr-1 py-1">
                  <input
                    readOnly
                    value={revealedSecret.secret}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 bg-transparent text-sm text-md-on-surface truncate focus:outline-none"
                  />
                  <button
                    onClick={() => copyToClipboard(revealedSecret.secret, "reveal-secret")}
                    className="p-2 hover:bg-md-surface-container-high rounded-lg transition-colors shrink-0"
                  >
                    {copiedField === "reveal-secret" ? (
                      <CheckCircle className="w-4 h-4 text-md-primary" />
                    ) : (
                      <Copy className="w-4 h-4 text-md-on-surface-variant" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={() => setRevealedSecret(null)}
              className="mt-6 w-full px-4 py-3 bg-md-primary text-md-on-primary rounded-full font-medium hover:bg-md-primary-hover transition-colors"
            >
              I&apos;ve copied it, close
            </button>
          </div>
        </div>
      )}

      {/* Revoke / rotate confirmation */}
      {confirmAction && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-md-surface-container border border-md-outline-variant rounded-2xl p-6 max-w-sm w-full animate-fade-in">
            <div className="flex items-center gap-2 text-md-error mb-2">
              <AlertTriangle className="w-5 h-5" />
              <h2 className="text-lg font-bold text-md-on-surface">
                {confirmAction.kind === "revoke" ? "Revoke this key?" : "Rotate this secret?"}
              </h2>
            </div>
            <p className="text-sm text-md-on-surface-variant mb-6">
              {confirmAction.kind === "revoke"
                ? "This is immediate and cannot be undone. Any integration using this key will stop working right away."
                : "This immediately invalidates the current secret. Any integration using the old secret will stop working until updated."}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmAction(null)}
                disabled={isActing}
                className="flex-1 px-4 py-2.5 border border-md-outline-variant rounded-full text-md-on-surface font-medium hover:bg-md-surface-container-high transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() =>
                  confirmAction.kind === "revoke"
                    ? handleRevoke(confirmAction.apiKey)
                    : handleRotate(confirmAction.apiKey)
                }
                disabled={isActing}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-md-error-container text-md-on-error-container rounded-full font-medium hover:opacity-80 transition-colors disabled:opacity-50"
              >
                {isActing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : confirmAction.kind === "revoke" ? (
                  "Revoke"
                ) : (
                  "Rotate"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
