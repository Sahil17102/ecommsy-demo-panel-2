import { Link } from "react-router-dom";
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
  return <div className="mx-auto max-w-6xl space-y-6 pb-8">
    <div><Link to="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to settings</Link>
      <div className="mt-4 flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08] text-primary"><Link2 className="h-5 w-5" /></span><div><h2 className="text-2xl font-bold text-foreground">Sales Channel Integrations</h2><p className="mt-1 text-sm text-muted">Connect stores and marketplaces to manage shipping in one place.</p></div><a href="/guides/connect-store" className="ml-2 mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Setup guide <ExternalLink className="h-3.5 w-3.5" /></a></div>
    </div>
    <div className="grid gap-4 md:grid-cols-2"><div className="rounded-2xl border border-border-light bg-background-elevated p-5"><p className="text-sm text-muted">Connected channels</p><p className="mt-1 text-3xl font-bold text-foreground">0</p></div><div className="rounded-2xl border border-border-light bg-background-elevated p-5"><p className="text-sm text-muted">Available now</p><p className="mt-1 text-3xl font-bold text-foreground">1</p></div></div>
    <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300"><LockKeyhole className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">Secure Shopify OAuth</p><p className="mt-1 text-sm">Approve access in Shopify. No API token or secret needs to be copied.</p></div></div>
    <div><h3 className="text-lg font-bold text-foreground">Stores &amp; marketplaces</h3><p className="mt-1 text-sm text-muted">Shopify is available for direct connection. More platforms are coming soon.</p></div>
    <div className="grid gap-4 lg:grid-cols-3"><article className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-full border border-border-light bg-[#96bf47]/10 text-[#6d9c1e]"><ShoppingBag className="h-6 w-6" /></span><span className="rounded-full bg-muted/10 px-3 py-1 text-[11px] font-semibold text-muted">Not connected</span></div><h3 className="mt-5 text-base font-bold text-foreground">Shopify</h3><p className="mt-1 min-h-10 text-sm leading-5 text-muted">Sync Shopify orders and fulfilments directly with Searchcraft.</p><Link to="/settings/api-integration" className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#008060] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#006e52]"><Link2 className="h-4 w-4" /> Connect Shopify</Link></article>{channels.map((channel) => <ChannelCard key={channel.name} {...channel} />)}</div>
    <div className="rounded-2xl border border-border-light bg-background-elevated p-5"><div className="flex items-start gap-3"><Code2 className="mt-0.5 h-5 w-5 text-primary" /><div><h3 className="text-base font-bold text-foreground">Custom API integration</h3><p className="mt-1 text-sm text-muted">Use Searchcraft API keys and webhooks to connect your own website, ERP or order management system.</p></div></div><Link to="/settings/api-integration" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white">Open API setup <ExternalLink className="h-4 w-4" /></Link></div>
    <p className="flex items-center gap-2 text-xs text-muted"><Globe2 className="h-4 w-4" /> Connected Shopify stores are verified immediately. No support ticket is created.</p>
  </div>;
}
