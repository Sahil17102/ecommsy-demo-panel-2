import { Link } from "react-router-dom";
import { ArrowLeft, Store } from "lucide-react";
import { ShopifySection } from "../api-integration";

export default function ManageChannelsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Settings
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
            <Store className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-xl font-bold text-foreground">Connected Channels</h2>
            <p className="text-xs text-muted">
              Connect sales channels, import orders and push tracking updates automatically.
            </p>
          </div>
        </div>
      </div>

      <ShopifySection />
    </div>
  );
}
