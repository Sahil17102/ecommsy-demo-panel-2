import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Code2, ExternalLink, Globe2, Link2, LockKeyhole, ShoppingBag } from "lucide-react";

const channels = [
  { name: "WooCommerce", description: "Connect your WooCommerce catalogue and orders.", letter: "W", color: "#96588a" },
  { name: "Amazon Seller", description: "Bring Amazon marketplace orders into one shipping panel.", letter: "A", color: "#f59e0b" },
  { name: "Flipkart Seller", description: "Bring Flipkart seller orders into one shipping panel.", letter: "F", color: "#2874f0" },
  { name: "Meesho", description: "Import and fulfil your Meesho orders from Searchcraft.", letter: "M", color: "#e91e63" },
  { name: "Magento", description: "Connect an Adobe Commerce or Magento storefront.", letter: "M", color: "#f26322" },
];

function ChannelCard({ name, description, letter, color }: (typeof channels)[number]) {
  return <article className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm">
    <div className="flex items-start justify-between gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-full border border-border-light bg-background text-lg font-bold" style={{ color }}>{letter}</span><span className="rounded-full bg-muted/10 px-3 py-1 text-[11px] font-semibold text-muted">Coming soon</span></div>
    <h3 className="mt-5 text-base font-bold text-foreground">{name}</h3><p className="mt-1 min-h-10 text-sm leading-5 text-muted">{description}</p>
    <button disabled className="mt-5 w-full rounded-xl bg-muted/10 px-4 py-2.5 text-sm font-semibold text-muted">Coming soon</button>
  </article>;
}

export default function ManageChannelsPage() {
  const navigate = useNavigate();
  const [shopifyOpen, setShopifyOpen] = useState(false);
  const [shopDomain, setShopDomain] = useState("");
  const [shopError, setShopError] = useState("");

  const continueToShopify = (event: FormEvent) => {
    event.preventDefault();
    const domain = shopDomain.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) {
      setShopError("Enter your permanent .myshopify.com store domain.");
      return;
    }
    setShopError("");
    setShopifyOpen(false);
    navigate(`/settings/api-integration?shopDomain=${encodeURIComponent(domain)}`);
  };

  return <div className="mx-auto max-w-6xl space-y-6 pb-8">
    <div><Link to="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to settings</Link>
      <div className="mt-4 flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08] text-primary"><Link2 className="h-5 w-5" /></span><div><h2 className="text-2xl font-bold text-foreground">Sales Channel Integrations</h2><p className="mt-1 text-sm text-muted">Connect stores and marketplaces to manage shipping in one place.</p></div><a href="/guides/connect-store" className="ml-2 mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Setup guide <ExternalLink className="h-3.5 w-3.5" /></a></div>
    </div>
    <div className="grid gap-4 md:grid-cols-2"><div className="rounded-2xl border border-border-light bg-background-elevated p-5"><p className="text-sm text-muted">Connected channels</p><p className="mt-1 text-3xl font-bold text-foreground">0</p></div><div className="rounded-2xl border border-border-light bg-background-elevated p-5"><p className="text-sm text-muted">Available now</p><p className="mt-1 text-3xl font-bold text-foreground">1</p></div></div>
    <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300"><LockKeyhole className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">Secure Shopify OAuth</p><p className="mt-1 text-sm">Approve access in Shopify. No API token or secret needs to be copied.</p></div></div>
    <div><h3 className="text-lg font-bold text-foreground">Stores &amp; marketplaces</h3><p className="mt-1 text-sm text-muted">Shopify is available for direct connection. More platforms are coming soon.</p></div>
    <div className="grid gap-4 lg:grid-cols-3"><article className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-full border border-border-light bg-[#96bf47]/10 text-[#6d9c1e]"><ShoppingBag className="h-6 w-6" /></span><span className="rounded-full bg-muted/10 px-3 py-1 text-[11px] font-semibold text-muted">Not connected</span></div><h3 className="mt-5 text-base font-bold text-foreground">Shopify</h3><p className="mt-1 min-h-10 text-sm leading-5 text-muted">Sync Shopify orders and fulfilments directly with Searchcraft.</p><button type="button" onClick={() => { setShopError(""); setShopifyOpen(true); }} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2f63e8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2756cf]"><Link2 className="h-4 w-4" /> Connect Shopify</button></article>{channels.map((channel) => <ChannelCard key={channel.name} {...channel} />)}</div>
    <div className="rounded-2xl border border-border-light bg-background-elevated p-5"><div className="flex items-start gap-3"><Code2 className="mt-0.5 h-5 w-5 text-primary" /><div><h3 className="text-base font-bold text-foreground">Custom API integration</h3><p className="mt-1 text-sm text-muted">Use Searchcraft API keys and webhooks to connect your own website, ERP or order management system.</p></div></div><Link to="/settings/api-integration" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white">Open API setup <ExternalLink className="h-4 w-4" /></Link></div>
    <p className="flex items-center gap-2 text-xs text-muted"><Globe2 className="h-4 w-4" /> Connected Shopify stores are verified immediately. No support ticket is created.</p>
    {shopifyOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShopifyOpen(false); }}>
      <form role="dialog" aria-modal="true" aria-labelledby="shopify-dialog-title" onSubmit={continueToShopify} className="w-full max-w-xl rounded-2xl bg-background-elevated p-7 shadow-2xl">
        <div className="flex items-start justify-between"><div className="flex items-start gap-4"><span className="flex h-12 w-12 items-center justify-center rounded-full border border-[#96bf47]/30 bg-[#96bf47]/10 text-xl font-bold text-[#6d9c1e]">S</span><div><h2 id="shopify-dialog-title" className="text-xl font-bold text-foreground">Connect Shopify store</h2><p className="mt-1 text-sm text-muted">You will approve Searchcraft securely inside Shopify.</p></div></div><button type="button" aria-label="Close" onClick={() => setShopifyOpen(false)} className="rounded-md p-1 text-2xl leading-none text-muted hover:bg-muted/10 hover:text-foreground">×</button></div>
        <label htmlFor="shopify-store-domain" className="mt-7 block text-sm font-semibold text-foreground">Shopify store domain</label>
        <input id="shopify-store-domain" autoFocus value={shopDomain} onChange={(event) => { setShopDomain(event.target.value); setShopError(""); }} placeholder="your-store.myshopify.com" className="mt-2 w-full rounded-xl border border-border-light bg-background px-4 py-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/20" />
        <p className="mt-2 text-xs text-muted">Use the permanent <strong>.myshopify.com</strong> domain. No API token or secret is required.</p>
        {shopError && <p className="mt-2 text-xs font-medium text-red-500">{shopError}</p>}
        <div className="mt-7 flex justify-end gap-3"><button type="button" onClick={() => setShopifyOpen(false)} className="rounded-xl border border-border-light bg-background px-5 py-3 text-sm font-semibold text-foreground hover:bg-muted/10">Cancel</button><button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-[#2f63e8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#2756cf]"><Link2 className="h-4 w-4" /> Continue to Shopify</button></div>
      </form>
    </div>}
  </div>;
}
