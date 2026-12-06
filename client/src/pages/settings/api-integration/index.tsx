import { useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Code2,
  Plus,
  Loader2,
  Copy,
  Check,
  X,
  Trash2,
  Pencil,
  Eye,
  EyeOff,
  KeyRound,
  Webhook as WebhookIcon,
  AlertTriangle,
  Activity,
  ExternalLink,
  Store,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import {
  useWebhooks,
  useCreateWebhook,
  useUpdateWebhook,
  useDeleteWebhook,
  useWebhookDeliveries,
  useMyApiKey,
  WEBHOOK_EVENTS,
  useShopifyConnection,
  useConnectShopify,
  useSyncShopify,
  useDisconnectShopify,
} from "./queries";
import type { Webhook } from "./types";

const inputClass =
  "w-full h-11 px-4 text-sm font-medium text-foreground bg-background rounded-xl border-2 border-border-light outline-none transition-all placeholder:text-tertiary hover:border-primary/20 focus:border-primary focus:bg-primary/[0.03] focus:shadow-md focus:shadow-primary/10";

const errMsg = (err: unknown, fallback: string) =>
  (err as { message?: string })?.message ?? fallback;

export default function ApiIntegrationPage() {
  const apiDocsUrl = `${String(import.meta.env.VITE_API_URL || "/api").replace(/\/api\/?$/, "")}/api-docs`;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div>
        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Settings
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
            <Code2 className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-xl font-bold text-foreground">API Integration</h2>
            <p className="text-xs text-muted">
              View your API key and subscribe to webhooks to integrate Searchcraft with your systems.
            </p>
          </div>
        </div>
        <a
          href={apiDocsUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Read the API documentation
        </a>
      </div>

      <ApiKeysSection />
      <WebhooksSection />
    </div>
  );
}

export function ShopifySection() {
  const { data: connection, isLoading } = useShopifyConnection();
  const connect = useConnectShopify();
  const sync = useSyncShopify();
  const disconnect = useDisconnectShopify();
  const [shopDomain, setShopDomain] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [editing, setEditing] = useState(false);

  const save = async () => {
    if (!shopDomain.trim() || !accessToken.trim() || !apiSecret.trim()) {
      toast.error("Store domain, Admin API access token and API secret are required");
      return;
    }
    try {
      await connect.mutateAsync({ shopDomain, accessToken, apiSecret });
      setAccessToken("");
      setApiSecret("");
      setEditing(false);
      toast.success("Shopify connected and webhooks registered");
    } catch (error) {
      toast.error(errMsg(error, "Could not connect Shopify"));
    }
  };

  const runSync = async () => {
    try {
      const result = await sync.mutateAsync();
      toast.success(`${result.imported} order${result.imported === 1 ? "" : "s"} imported (${result.skipped} already present)`);
    } catch (error) {
      toast.error(errMsg(error, "Shopify sync failed"));
    }
  };

  const remove = async () => {
    if (!window.confirm("Disconnect this Shopify store? Imported Searchcraft orders will be kept.")) return;
    try {
      await disconnect.mutateAsync();
      toast.success("Shopify disconnected");
    } catch (error) {
      toast.error(errMsg(error, "Could not disconnect Shopify"));
    }
  };

  const showForm = !connection || editing;
  return (
    <div className="rounded-xl border border-border-light bg-background-elevated">
      <div className="flex items-center justify-between border-b border-border-light px-5 py-3">
        <div className="flex items-center gap-2">
          <Store className="h-4 w-4 text-[#95BF47]" />
          <h3 className="text-sm font-bold text-foreground">Shopify custom app</h3>
        </div>
        {connection && !editing && (
          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">Connected</span>
        )}
      </div>
      {isLoading ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted" /></div>
      ) : showForm ? (
        <div className="space-y-4 p-5">
          <div className="rounded-lg bg-primary/[0.05] p-3 text-xs text-muted">
            In Shopify Admin, create a custom app and enable <b>read_orders</b> plus
            <b> write_merchant_managed_fulfillment_orders</b>. Install it, then paste the credentials below.
            Searchcraft verifies them immediately and registers order webhooks automatically.
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-foreground">Shop domain</span>
            <input className={inputClass} value={shopDomain} onChange={(e) => setShopDomain(e.target.value)} placeholder="your-store.myshopify.com" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-foreground">Admin API access token</span>
            <input type="password" className={inputClass} value={accessToken} onChange={(e) => setAccessToken(e.target.value)} placeholder="shpat_..." autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-foreground">API secret key</span>
            <input type="password" className={inputClass} value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} placeholder="Used to verify Shopify webhooks" autoComplete="off" />
          </label>
          <div className="flex justify-end gap-2">
            {editing && <button onClick={() => setEditing(false)} className="rounded-lg border border-border-light px-3 py-2 text-sm">Cancel</button>}
            <button onClick={save} disabled={connect.isPending} className="inline-flex items-center gap-2 rounded-lg bg-[#008060] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {connect.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Connect & test
            </button>
          </div>
        </div>
      ) : connection ? (
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">{connection.shopName || connection.shopDomain}</p>
              <p className="mt-0.5 text-xs text-muted">{connection.shopDomain} · token ending {connection.tokenLast4}</p>
              <p className="mt-2 text-xs text-muted">Last sync: {connection.lastSyncAt ? new Date(connection.lastSyncAt).toLocaleString() : "not synced yet"}</p>
              {connection.lastError && <p className="mt-2 text-xs text-error">Last error: {connection.lastError}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={runSync} disabled={sync.isPending} className="inline-flex items-center gap-1.5 rounded-lg bg-[#008060] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${sync.isPending ? "animate-spin" : ""}`} /> Import orders
              </button>
              <button onClick={() => { setShopDomain(connection.shopDomain); setEditing(true); }} className="rounded-lg border border-border-light px-3 py-2 text-xs font-medium">Update credentials</button>
              <button onClick={remove} disabled={disconnect.isPending} className="inline-flex items-center gap-1.5 rounded-lg border border-error/30 px-3 py-2 text-xs font-medium text-error"><Unplug className="h-3.5 w-3.5" /> Disconnect</button>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted">New unfulfilled orders import as drafts. When a draft is booked, its AWB, carrier and tracking URL are written back to Shopify and the customer can be notified.</p>
        </div>
      ) : null}
    </div>
  );
}

/* ──────────────────────────── API Keys ──────────────────────────── */

function ApiKeysSection() {
  const { data: apiKey, isLoading } = useMyApiKey();
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyKey = async () => {
    if (!apiKey?.key) return;
    await navigator.clipboard.writeText(apiKey.key);
    setCopied(true);
    toast.success("API key copied");
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="rounded-xl border border-border-light bg-background-elevated">
      <div className="flex items-center gap-2 border-b border-border-light px-5 py-3">
        <KeyRound className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">API Key</h3>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted" />
        </div>
      ) : !apiKey ? (
        <div className="px-5 py-10 text-center">
          <KeyRound className="mx-auto mb-2 h-8 w-8 text-muted/40" />
          <p className="text-sm font-medium text-foreground">No API key issued yet</p>
          <p className="mt-1 text-xs text-muted">
            No API key has been issued for your account yet. Contact support to get one.
          </p>
        </div>
      ) : (
        <div className="p-5">
          <span className="mb-1 block text-xs font-medium text-foreground">Your API key</span>
          <div className="flex items-center gap-2 rounded-lg border border-border-light bg-background p-3">
            <code className="flex-1 truncate font-mono text-sm text-foreground">
              {showKey && apiKey.key ? apiKey.key : apiKey.maskedKey}
            </code>
            {apiKey.key && (
              <button
                onClick={() => setShowKey((s) => !s)}
                className="text-muted hover:text-foreground"
                title={showKey ? "Hide" : "Reveal"}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
            <button
              onClick={copyKey}
              disabled={!apiKey.key}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              Last used:{" "}
              {apiKey.lastUsedAt ? new Date(apiKey.lastUsedAt).toLocaleDateString() : "never"}
            </span>
            <span>Created {new Date(apiKey.createdAt).toLocaleDateString()}</span>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            Issued by Searchcraft — contact your account manager to rotate this key.
          </p>
        </div>
      )}
    </div>
  );
}

/* ──────────────────────────── Webhooks ──────────────────────────── */

function WebhooksSection() {
  const { data: webhooks = [], isLoading } = useWebhooks();
  const createMutation = useCreateWebhook();
  const updateMutation = useUpdateWebhook();
  const deleteMutation = useDeleteWebhook();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Webhook | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Webhook | null>(null);
  const [deliveriesFor, setDeliveriesFor] = useState<Webhook | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (w: Webhook) => {
    setEditing(w);
    setFormOpen(true);
  };

  const handleSubmit = async (values: { url: string; events: string[]; description: string }) => {
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          id: editing.id,
          payload: { url: values.url, events: values.events, description: values.description },
        });
        toast.success("Webhook updated");
      } else {
        await createMutation.mutateAsync({
          url: values.url,
          events: values.events,
          description: values.description || undefined,
        });
        toast.success("Webhook created");
      }
      setFormOpen(false);
      setEditing(null);
    } catch (err) {
      toast.error(errMsg(err, "Failed to save webhook"));
    }
  };

  const handleToggle = async (w: Webhook) => {
    try {
      await updateMutation.mutateAsync({ id: w.id, payload: { isActive: !w.isActive } });
    } catch (err) {
      toast.error(errMsg(err, "Failed to update webhook"));
    }
  };

  const handleDelete = async (w: Webhook) => {
    try {
      await deleteMutation.mutateAsync(w.id);
      toast.success("Webhook deleted");
    } catch (err) {
      toast.error(errMsg(err, "Failed to delete webhook"));
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="rounded-xl border border-border-light bg-background-elevated">
      <div className="flex items-center justify-between border-b border-border-light px-5 py-3">
        <div className="flex items-center gap-2">
          <WebhookIcon className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            Webhooks <span className="font-normal text-muted">({webhooks.length})</span>
          </h3>
        </div>
        {!formOpen && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            Add webhook
          </button>
        )}
      </div>

      <AnimatePresence>
        {formOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden border-b border-border-light"
          >
            <WebhookForm
              initial={editing}
              isPending={createMutation.isPending || updateMutation.isPending}
              onSubmit={handleSubmit}
              onCancel={() => {
                setFormOpen(false);
                setEditing(null);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted" />
        </div>
      ) : webhooks.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <WebhookIcon className="mx-auto mb-2 h-8 w-8 text-muted/40" />
          <p className="text-sm font-medium text-foreground">No webhooks yet</p>
          <p className="mt-1 text-xs text-muted">
            Add an endpoint to receive real-time shipment lifecycle events.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border-light">
          {webhooks.map((w) => (
            <WebhookRow
              key={w.id}
              webhook={w}
              onEdit={() => openEdit(w)}
              onToggle={() => handleToggle(w)}
              onDelete={() => setConfirmDelete(w)}
              onViewDeliveries={() => setDeliveriesFor(w)}
            />
          ))}
        </ul>
      )}

      <AnimatePresence>
        {confirmDelete && (
          <ConfirmModal
            title="Delete webhook"
            description={`Stop sending events to ${confirmDelete.url}? This can't be undone.`}
            confirmLabel="Delete"
            isPending={deleteMutation.isPending}
            onConfirm={() => handleDelete(confirmDelete)}
            onCancel={() => setConfirmDelete(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deliveriesFor && (
          <DeliveriesModal webhook={deliveriesFor} onClose={() => setDeliveriesFor(null)} />
        )}
      </AnimatePresence>
    </div>
  );
}

function WebhookRow({
  webhook,
  onEdit,
  onToggle,
  onDelete,
  onViewDeliveries,
}: {
  webhook: Webhook;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onViewDeliveries: () => void;
}) {
  const [showSecret, setShowSecret] = useState(false);
  const [copied, setCopied] = useState(false);

  const copySecret = async () => {
    if (!webhook.secret) return;
    await navigator.clipboard.writeText(webhook.secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <li className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold text-foreground">{webhook.url}</p>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                webhook.isActive
                  ? "bg-emerald-500/10 text-emerald-600"
                  : "bg-gray-500/10 text-gray-500"
              }`}
            >
              {webhook.isActive ? "Active" : "Paused"}
            </span>
          </div>
          {webhook.description && (
            <p className="mt-0.5 truncate text-xs text-muted">{webhook.description}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            {webhook.events.map((e) => (
              <span
                key={e}
                className="inline-flex items-center rounded-md bg-primary/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-primary"
              >
                {e}
              </span>
            ))}
          </div>

          {webhook.secret && (
            <div className="mt-2 flex items-center gap-2 text-xs text-muted">
              <span className="font-medium">Secret:</span>
              <code className="font-mono">
                {showSecret ? webhook.secret : "•".repeat(24)}
              </code>
              <button
                onClick={() => setShowSecret((s) => !s)}
                className="text-muted hover:text-foreground"
                title={showSecret ? "Hide" : "Reveal"}
              >
                {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                onClick={copySecret}
                className="text-muted hover:text-foreground"
                title="Copy secret"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={onViewDeliveries}
            className="inline-flex items-center gap-1 rounded-md border border-border-light px-2 py-1.5 text-xs font-medium text-foreground hover:bg-background"
            title="Recent deliveries"
          >
            <Activity className="h-3.5 w-3.5" />
            Logs
          </button>
          <button
            onClick={onToggle}
            className="inline-flex items-center rounded-md border border-border-light px-2 py-1.5 text-xs font-medium text-foreground hover:bg-background"
          >
            {webhook.isActive ? "Pause" : "Resume"}
          </button>
          <button
            onClick={onEdit}
            className="inline-flex items-center rounded-md border border-border-light px-2 py-1.5 text-xs font-medium text-foreground hover:bg-background"
            title="Edit"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onDelete}
            className="inline-flex items-center rounded-md border border-border-light px-2 py-1.5 text-xs font-medium text-error hover:bg-error/5"
            title="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
}

function WebhookForm({
  initial,
  isPending,
  onSubmit,
  onCancel,
}: {
  initial: Webhook | null;
  isPending: boolean;
  onSubmit: (values: { url: string; events: string[]; description: string }) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState(initial?.url ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [events, setEvents] = useState<string[]>(initial?.events ?? []);

  const toggleEvent = (e: string) =>
    setEvents((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));

  const submit = () => {
    if (!url.trim()) {
      toast.error("Endpoint URL is required");
      return;
    }
    if (events.length === 0) {
      toast.error("Select at least one event");
      return;
    }
    onSubmit({ url: url.trim(), events, description });
  };

  return (
    <div className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h4 className="text-sm font-bold text-foreground">
          {initial ? "Edit webhook" : "Add a webhook"}
        </h4>
        <button onClick={onCancel} className="text-muted hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-foreground">Endpoint URL</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className={inputClass}
            placeholder="https://example.com/webhooks/searchcraft"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-foreground">Description (optional)</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={inputClass}
            placeholder="What is this endpoint for?"
          />
        </label>

        <div>
          <span className="mb-2 block text-xs font-medium text-foreground">
            Events <span className="text-muted">({events.length} selected)</span>
          </span>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {WEBHOOK_EVENTS.map((e) => {
              const checked = events.includes(e);
              return (
                <button
                  type="button"
                  key={e}
                  onClick={() => toggleEvent(e)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    checked
                      ? "border-primary bg-primary/[0.06] text-primary"
                      : "border-border-light text-foreground hover:bg-background"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      checked ? "border-primary bg-primary text-white" : "border-border-light"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  {e}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          onClick={onCancel}
          className="rounded-lg border border-border-light px-3 py-2 text-sm font-medium text-foreground hover:bg-background"
        >
          Cancel
        </button>
        <button
          onClick={submit}
          disabled={isPending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
        >
          {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {initial ? "Save changes" : "Create webhook"}
        </button>
      </div>
    </div>
  );
}

function DeliveriesModal({ webhook, onClose }: { webhook: Webhook; onClose: () => void }) {
  const { data: deliveries = [], isLoading } = useWebhookDeliveries(webhook.id);

  return (
    <ModalShell onClose={onClose} maxWidth="max-w-2xl">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
          <Activity className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-foreground">Recent deliveries</h3>
          <p className="truncate text-xs text-muted">{webhook.url}</p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted" />
        </div>
      ) : deliveries.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No deliveries yet.</p>
      ) : (
        <div className="max-h-[50vh] overflow-y-auto">
          <ul className="divide-y divide-border-light">
            {deliveries.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{d.event}</p>
                  <p className="text-muted">
                    {new Date(d.createdAt).toLocaleString()} · {d.attempts} attempt
                    {d.attempts === 1 ? "" : "s"}
                    {d.error ? ` · ${d.error}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    d.status === "success"
                      ? "bg-emerald-500/10 text-emerald-600"
                      : d.status === "failed"
                        ? "bg-red-500/10 text-red-500"
                        : "bg-amber-500/10 text-amber-600"
                  }`}
                >
                  {d.responseStatus ?? d.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 flex justify-end">
        <button
          onClick={onClose}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90"
        >
          Done
        </button>
      </div>
    </ModalShell>
  );
}

/* ──────────────────────────── Shared modals ──────────────────────────── */

function ModalShell({
  children,
  onClose,
  maxWidth = "max-w-md",
}: {
  children: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className={`w-full ${maxWidth} rounded-xl bg-background-elevated p-6 shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function ConfirmModal({
  title,
  description,
  confirmLabel,
  isPending,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  isPending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ModalShell onClose={onCancel} maxWidth="max-w-sm">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-error/10 text-error">
          <AlertTriangle className="h-4 w-4" />
        </span>
        <h3 className="text-base font-bold text-foreground">{title}</h3>
      </div>
      <p className="text-sm text-muted">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          onClick={onCancel}
          className="rounded-lg border border-border-light px-3 py-2 text-sm font-medium text-foreground hover:bg-background"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          disabled={isPending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-error px-3 py-2 text-sm font-semibold text-white hover:bg-error/90 disabled:opacity-50"
        >
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}
