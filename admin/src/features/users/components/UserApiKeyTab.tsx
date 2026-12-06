import { useState } from "react";
import { Button, Modal, Popconfirm, Spin, Empty, message } from "antd";
import { Copy, Check, Eye, EyeOff, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import {
  useUserApiKey,
  useIssueUserApiKey,
  useRevokeUserApiKey,
} from "../queries";

/** Reveal-once modal for a freshly issued key (same pattern as TempPasswordModal). */
function RevealKeyModal({
  open,
  onClose,
  targetName,
  apiKey,
}: {
  open: boolean;
  onClose: () => void;
  targetName: string;
  apiKey: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopied(true);
      message.success("API key copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      message.error("Failed to copy");
    }
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={
        <span className="flex items-center gap-2">
          <KeyRound size={16} className="text-primary" />
          API key issued
        </span>
      }
      footer={
        <Button type="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className="text-sm text-muted">
        A new API key has been issued for{" "}
        <span className="font-medium text-foreground">{targetName}</span>. The seller can also view
        it from Settings → API Integration.
      </p>

      <div className="mt-4 flex items-center gap-2 rounded-lg border border-border-light bg-background p-3">
        <code className="flex-1 truncate font-mono text-sm text-foreground">{apiKey}</code>
        <Button
          size="small"
          icon={copied ? <Check size={12} /> : <Copy size={12} />}
          onClick={copy}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </Modal>
  );
}

interface UserApiKeyTabProps {
  userId: string;
  ownerName: string;
}

export function UserApiKeyTab({ userId, ownerName }: UserApiKeyTabProps) {
  const { data, isLoading } = useUserApiKey(userId);
  const issueMutation = useIssueUserApiKey(userId);
  const revokeMutation = useRevokeUserApiKey(userId);

  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);

  const apiKey = data?.apiKey ?? null;

  async function copy() {
    if (!apiKey?.key) return;
    try {
      await navigator.clipboard.writeText(apiKey.key);
      setCopied(true);
      message.success("API key copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      message.error("Failed to copy");
    }
  }

  async function handleIssue() {
    try {
      const result = await issueMutation.mutateAsync();
      if (result.apiKey?.key) setNewKey(result.apiKey.key);
      message.success(apiKey ? "API key regenerated" : "API key issued");
    } catch (err) {
      message.error((err as { message?: string })?.message ?? "Failed to issue key");
    }
  }

  async function handleRevoke() {
    try {
      await revokeMutation.mutateAsync();
      message.success("API key revoked");
    } catch (err) {
      message.error((err as { message?: string })?.message ?? "Failed to revoke key");
    }
  }

  return (
    <div className="pt-1 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-foreground">API Key</h3>
          <p className="text-xs text-muted mt-0.5">
            One API key per account for{" "}
            <span className="font-medium">{ownerName}</span>. Issued by Searchcraft — the seller can
            only view it.
          </p>
        </div>
        {!apiKey && (
          <Button
            type="primary"
            icon={<KeyRound size={14} />}
            loading={issueMutation.isPending}
            onClick={handleIssue}
          >
            Issue key
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Spin />
        </div>
      ) : !apiKey ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No API key has been issued for this account yet"
        />
      ) : (
        <div className="rounded-lg border border-border-light bg-background p-4 space-y-3">
          <span className="block text-xs font-medium text-foreground">Active API key</span>
          <div className="flex items-center gap-2 rounded-lg border border-border-light bg-background-elevated p-3">
            <code className="flex-1 truncate font-mono text-sm text-foreground">
              {showKey && apiKey.key ? apiKey.key : apiKey.maskedKey}
            </code>
            {apiKey.key && (
              <Button
                size="small"
                type="text"
                icon={showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                onClick={() => setShowKey((s) => !s)}
                title={showKey ? "Hide" : "Reveal"}
              />
            )}
            <Button
              size="small"
              icon={copied ? <Check size={12} /> : <Copy size={12} />}
              onClick={copy}
              disabled={!apiKey.key}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span>
              Last used:{" "}
              {apiKey.lastUsedAt ? new Date(apiKey.lastUsedAt).toLocaleString() : "never"}
            </span>
            <span>Created {new Date(apiKey.createdAt).toLocaleDateString()}</span>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Popconfirm
              title="Regenerate API key?"
              description="The current key will stop working immediately and a new one is issued."
              okText="Regenerate"
              onConfirm={handleIssue}
            >
              <Button icon={<RefreshCw size={14} />} loading={issueMutation.isPending}>
                Regenerate
              </Button>
            </Popconfirm>
            <Popconfirm
              title="Revoke API key?"
              description="Any integration using this key will immediately stop working."
              okText="Revoke"
              okButtonProps={{ danger: true }}
              onConfirm={handleRevoke}
            >
              <Button danger icon={<Trash2 size={14} />} loading={revokeMutation.isPending}>
                Revoke
              </Button>
            </Popconfirm>
          </div>
        </div>
      )}

      {newKey && (
        <RevealKeyModal
          open
          onClose={() => setNewKey(null)}
          targetName={ownerName}
          apiKey={newKey}
        />
      )}
    </div>
  );
}
