import { Tag } from "antd";
import { getSpVariant } from "@/lib/constants";

interface ServiceProviderBadgeProps {
  /**
   * Service provider slug (e.g. "delhivery"). Null/empty for orders that have
   * no provider yet — a draft with no courier picked, or a manual order.
   */
  slug: string | null | undefined;
  /** Override the display label (uses slug→label mapping by default) */
  label?: string | null;
}

/**
 * Consistent color-coded badge for service providers.
 * Uses Ant Design Tag with per-provider color variants.
 */
export default function ServiceProviderBadge({ slug, label }: ServiceProviderBadgeProps) {
  if (!slug) return <span className="text-xs text-muted">—</span>;

  const variant = getSpVariant(slug);

  return (
    <Tag bordered={false} color={variant.color}>
      {variant.label ?? label}
    </Tag>
  );
}
