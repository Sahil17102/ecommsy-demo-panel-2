import { useState } from "react";
import { motion } from "framer-motion";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  Truck,
  MapPin,
  Package,
  Calendar,
  User,
  Phone,
  Mail,
  Weight,
  IndianRupee,
  Hash,
  AlertCircle,
  Box,
  Ruler,
  BadgeCheck,
  Clock,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  FileText,
  Receipt,
  AlertTriangle,
  ScrollText,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { useOrder, useRetryFailed } from "@/queries/useOrders";
import OrderLogsDrawer from "@/pages/OrdersPage/components/OrderLogsDrawer";
import { failureOf, canRetry, activeJobLabel, isInQueue } from "@/pages/OrdersPage/config";
import { formatCurrency, formatKeyword } from "@/lib/utils";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import { ordersApi } from "@/lib/ordersApi";
import type { OrderStatus, OrderRate } from "@/lib/ordersApi";

import { fadeUp } from "./animations";
import { CopyButton } from "./components/CopyButton";
import { DownloadButton } from "./components/DownloadButton";
import { Section, InfoRow } from "./components/Section";
import { ChargeBar } from "./components/ChargeBar";
import { StatChip } from "./components/StatChip";
import { StatusJourney, NORMAL_JOURNEY } from "./components/StatusJourney";
import { TrackingTimeline } from "./components/TrackingTimeline";
import { OrderActions } from "./components/OrderActions";

/**
 * Weights are stored in GRAMS everywhere (the bulk template column is
 * `weight_grams`), so render them as kg without mislabelling the raw gram value.
 * Trims trailing zeros: 200g → "0.2", 1500g → "1.5", 204g → "0.204".
 */
function gramsToKg(grams: number | string | null | undefined): string {
  const g = Number(grams) || 0;
  return (g / 1000).toFixed(3).replace(/\.?0+$/, "") || "0";
}

/**
 * A draft has no rate snapshot until a courier is picked, so the whole charges
 * section renders against zeros instead of blowing up on `order.rate.forward`.
 */
const EMPTY_RATE: OrderRate = {
  forward: 0,
  rto: 0,
  codCharges: 0,
  otherCharges: 0,
  freightCharge: 0,
  totalCharge: 0,
  zone: "—",
};

/** Renders a value that is null on drafts as an em dash. */
function orDash(value: number | string | null | undefined): string {
  return value == null || value === "" ? "—" : String(value);
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: order, isLoading, isError } = useOrder(id ?? "");
  const retryFailed = useRetryFailed();
  const [logsOpen, setLogsOpen] = useState(false);

  // ── Loading ──
  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="skeleton h-4 w-28 rounded" />
        <div className="skeleton h-52 rounded-3xl" />
        <div className="skeleton h-24 rounded-2xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-20 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="skeleton h-52 rounded-2xl" />
          <div className="skeleton h-52 rounded-2xl" />
        </div>
        <div className="skeleton h-44 rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="skeleton h-44 rounded-2xl" />
          <div className="skeleton h-44 rounded-2xl" />
        </div>
      </div>
    );
  }

  // ── Error ──
  if (isError || !order) {
    return (
      <div className="max-w-5xl mx-auto">
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors mb-6 no-underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Orders
        </Link>
        <div className="bg-background-elevated rounded-2xl border border-border-light p-8 sm:p-14 flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-full bg-error-bg flex items-center justify-center mb-4">
            <AlertCircle className="w-6 h-6 text-error" />
          </div>
          <h2 className="text-base font-bold text-foreground mb-2">Order not found</h2>
          <p className="text-sm text-muted">
            This order may have been removed or you don't have access.
          </p>
          <Link
            to="/orders"
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-primary border-2 border-primary/20 hover:bg-primary/[0.04] transition-colors no-underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Orders
          </Link>
        </div>
      </div>
    );
  }

  // ── Draft-safe views of the nullable fields ──
  // A draft is saved mid-flow: no courier picked yet means no rate snapshot, no
  // AWB, and possibly no delivery address or products. Reading through them
  // directly is what used to crash this page with "Cannot read properties of
  // null (reading 'forward')".
  const rate = order.rate ?? EMPTY_RATE;
  const products = order.products ?? [];
  const deliveryAddress = order.deliveryAddress;
  const hasAwb = !!order.awb;

  const status =
    ORDER_STATUS_CONFIG[order.status] ??
    { label: formatKeyword(order.status), className: "bg-gray-500/10 text-gray-500 border-gray-500/20" };
  const createdDate = new Date(order.createdAt).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const totalForBars = rate.forward + rate.rto + rate.codCharges + rate.otherCharges;

  // Compute journey step info for the header label
  const isRTOStatus =
    order.status === "rto_initiated" || order.status === "rto_delivered";
  const journeySteps = isRTOStatus
    ? [
        ...NORMAL_JOURNEY.slice(0, 3),
        { status: "rto_initiated" as OrderStatus, label: "RTO Initiated", short: "RTO Init" },
        { status: "rto_delivered" as OrderStatus, label: "RTO Delivered", short: "RTO Dlvd" },
      ]
    : NORMAL_JOURNEY;
  const journeyActiveIdx = journeySteps.findIndex((s) => s.status === order.status);
  const journeyStepLabel =
    order.status === "cancelled"
      ? "Cancelled"
      : journeySteps[journeyActiveIdx]?.label ?? status.label;
  const journeyStepNum = order.status === "cancelled" ? null : journeyActiveIdx + 1;
  const journeyTotalSteps = order.status === "cancelled" ? null : journeySteps.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
      className="max-w-5xl mx-auto space-y-4 pb-8"
    >
      {/* ── Back nav ─────────────────────────────────────────────────────── */}
      <motion.div {...fadeUp(0)}>
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors no-underline group"
        >
          <motion.span
            className="inline-flex"
            whileHover={{ x: -3 }}
            transition={{ type: "spring", stiffness: 400, damping: 20 }}
          >
            <ArrowLeft className="w-4 h-4" />
          </motion.span>
          Back to Orders
        </Link>
      </motion.div>

      {/* ── Queue work in flight ─────────────────────────────────────────── */}
      {/* Manifest and cancel jobs don't change the order's status, so without
          this the page looks idle while the worker is mid-call. */}
      {isInQueue(order) && (
        <motion.div
          {...fadeUp(0.03)}
          className="flex items-center gap-2.5 rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.05] px-4 py-3"
        >
          <Loader2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400 animate-spin shrink-0" />
          <p className="text-sm text-foreground">
            {activeJobLabel(order) ?? "Working…"}
            <span className="text-muted"> — the background queue is handling this order.</span>
          </p>
        </motion.div>
      )}

      {/* ── Booking failure ──────────────────────────────────────────────── */}
      {/* A failed order otherwise looks like an ordinary unbooked one; this is
          where the seller finds out why, and gets back on track. */}
      {order.status === "failed" && (
        <motion.div
          {...fadeUp(0.03)}
          className="rounded-2xl border border-red-500/25 bg-red-500/[0.05] p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-red-500">Booking failed — nothing was charged</p>
              <p className="text-sm text-foreground mt-1 break-words">
                {failureOf(order)?.error ?? "The courier could not book this shipment."}
              </p>
              {(() => {
                const failure = failureOf(order);
                if (!failure) return null;
                return (
                  <p className="text-[11px] text-muted mt-1.5">
                    {failure.attempts != null && `${failure.attempts} attempts`}
                    {failure.stage && ` · stopped at ${failure.stage}`}
                    {failure.batchId && ` · batch ${failure.batchId.slice(0, 8)}`}
                  </p>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                {canRetry(order) && (
                  <button
                    onClick={() => retryFailed.mutate([order.id])}
                    disabled={retryFailed.isPending}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary/90 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${retryFailed.isPending ? "animate-spin" : ""}`} />
                    {retryFailed.isPending ? "Queueing…" : "Retry booking"}
                  </button>
                )}
                <button
                  onClick={() => setLogsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors"
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  View logs
                </button>
                <Link
                  to={`/orders/${order.id}/edit`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors no-underline"
                >
                  Edit &amp; fix
                </Link>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      <OrderLogsDrawer
        orderId={logsOpen ? order.id : null}
        orderNumber={order.orderId}
        onClose={() => setLogsOpen(false)}
      />

      {/* ── Hero card ────────────────────────────────────────────────────── */}
      <motion.div
        {...fadeUp(0.05)}
        whileHover={{ boxShadow: "0 6px 32px 0 rgba(0,0,0,0.08)", transition: { duration: 0.22 } }}
        className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden"
      >
        {/* Main content */}
        <div className="flex flex-col sm:flex-row sm:items-stretch">
          {/* Left: Order identity */}
          <div className="flex-1 min-w-0 px-4 pt-4 pb-4 sm:px-7 sm:pt-7 sm:pb-6">
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full border ${status.className}`}
              >
                <motion.span
                  className="w-1.5 h-1.5 rounded-full bg-current"
                  animate={{ opacity: [1, 0.4, 1] }}
                  transition={{ repeat: Infinity, duration: 1.8 }}
                />
                {status.label}
              </span>
              <span
                className={`inline-flex items-center px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                  order.orderType === "B2B"
                    ? "bg-indigo-500/10 text-indigo-500 border-indigo-500/20"
                    : "bg-primary/[0.06] text-primary border-primary/[0.15]"
                }`}
              >
                {order.orderType}
              </span>
            </div>

            <h1 className="text-xl sm:text-[28px] font-bold text-foreground tracking-tight leading-none mb-3 font-mono">
              {order.orderId}
            </h1>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-muted">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-tertiary" />
                Created {createdDate}
              </span>
              {order.shippedAt && (
                <span className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-tertiary" />
                  Shipped {formatDate(order.shippedAt)}
                </span>
              )}
              {order.deliveredAt && (
                <span className="flex items-center gap-1.5 text-success font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Delivered {formatDate(order.deliveredAt)}
                </span>
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="hidden sm:block w-px bg-border-light/70 my-5" />
          <div className="sm:hidden h-px bg-border-light/60 mx-7" />

          {/* Right: Total charge */}
          <div className="flex flex-col justify-center items-start sm:items-end px-4 pb-4 pt-3 sm:px-7 sm:pb-7 sm:pt-7 sm:min-w-[200px]">
            <p className="text-[10px] font-semibold text-tertiary uppercase tracking-[0.12em] mb-2">
              Total Charge
            </p>
            <motion.p
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.15, duration: 0.35 }}
              className="text-2xl sm:text-[32px] font-bold text-foreground tabular-nums leading-none mb-3"
            >
              {formatCurrency(rate.totalCharge)}
            </motion.p>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-full border ${
                order.paymentType === "cod"
                  ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                  : "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
              }`}
            >
              <IndianRupee className="w-3 h-3" />
              {order.paymentType === "cod" ? "Cash on Delivery" : "Prepaid"}
            </span>
          </div>
        </div>

        {/* Bottom info strip */}
        <div className="border-t border-border-light bg-surface-muted/30">
          <div className="flex flex-col sm:flex-row sm:divide-x divide-border-light">
            {/* AWB */}
            <div className="flex items-center gap-3.5 px-4 py-3 sm:px-6 sm:py-4 flex-1 min-w-0">
              <Hash className="w-4 h-4 text-tertiary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[9px] font-semibold text-tertiary uppercase tracking-[0.1em] mb-0.5">
                  AWB Number
                </p>
                <p className="text-[13px] font-bold font-mono text-foreground truncate">
                  {order.awb || "Not booked yet"}
                </p>
              </div>
              {hasAwb && <CopyButton text={order.awb!} label="AWB" size="md" />}
            </div>

            <div className="sm:hidden h-px bg-border-light/60 mx-6" />

            {/* Courier */}
            <div className="flex items-center gap-3.5 px-4 py-3 sm:px-6 sm:py-4 sm:flex-1">
              <Truck className="w-4 h-4 text-primary shrink-0" />
              <div>
                <p className="text-[9px] font-semibold text-tertiary uppercase tracking-[0.1em] mb-0.5">
                  Courier Partner
                </p>
                <p className="text-[13px] font-bold text-primary capitalize">
                  {order.courierName || "Searchcraft Courier"}
                </p>
              </div>
            </div>

            <div className="sm:hidden h-px bg-border-light/60 mx-6" />

            {/* Zone */}
            {/* <div className="flex items-center gap-3.5 px-4 py-3 sm:px-6 sm:py-4 sm:flex-1">
              <BadgeCheck className="w-4 h-4 text-tertiary shrink-0" />
              <div>
                <p className="text-[9px] font-semibold text-tertiary uppercase tracking-[0.1em] mb-0.5">
                  Delivery Zone
                </p>
                <p className="text-[13px] font-bold text-foreground">{rate.zone}</p>
              </div>
            </div> */}

            <div className="sm:hidden h-px bg-border-light/60 mx-6" />

            {/* Documents — a draft has no AWB, so there is no label to fetch. */}
            <div className="flex items-center gap-2.5 px-4 py-3 sm:px-6 sm:py-4">
              {hasAwb && (
                <DownloadButton
                  label="Shipping Label"
                  icon={<FileText className="w-4 h-4" />}
                  onClick={() => ordersApi.downloadLabel(order.id, order.awb!)}
                  variant="primary"
                />
              )}
              <DownloadButton
                label="Invoice"
                icon={<Receipt className="w-4 h-4" />}
                onClick={() => ordersApi.downloadInvoice(order.id, order.orderId)}
                variant="dark"
              />
              {/* The hand-over sheet for this one shipment — same courier-wise
                  layout as the bulk download, so the executive signs the sheet
                  they always sign. Nothing to hand over without an AWB. */}
              {hasAwb && (
                <DownloadButton
                  label="Manifest"
                  icon={<ScrollText className="w-4 h-4" />}
                  onClick={() => ordersApi.downloadOrderManifest(order.id, order.orderId)}
                />
              )}
            </div>
          </div>
        </div>
      </motion.div>

      {/* ── Actions Bar ──────────────────────────────────────────────────── */}
      <OrderActions order={order} />

      {/* ── Status Journey ───────────────────────────────────────────────── */}
      <motion.div
        {...fadeUp(0.1)}
        className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-border-light/60 bg-surface-muted/20">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground leading-tight">
                Shipment Journey
              </h3>
              {journeyStepNum && journeyTotalSteps && (
                <p className="text-[10px] text-muted mt-0.5">
                  Step {journeyStepNum} of {journeyTotalSteps} —{" "}
                  <span className="font-semibold text-primary">{journeyStepLabel}</span>
                </p>
              )}
            </div>
          </div>
          <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${status.className}`}>
            {status.label}
          </span>
        </div>
        <div className="px-4 py-3 sm:px-5 sm:py-4">
          <StatusJourney status={order.status} />
        </div>
      </motion.div>

      {/* ── Tracking Timeline ──────────────────────────────────────────────── */}
      <motion.div
        {...fadeUp(0.12)}
        className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 sm:px-5 sm:py-3.5 border-b border-border-light/60 bg-surface-muted/20">
          <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-500 flex items-center justify-center">
            <Clock className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-sm font-bold text-foreground leading-tight">Tracking History</h3>
        </div>
        <div className="px-4 py-3 sm:px-5 sm:py-4">
          <TrackingTimeline orderId={order.id} />
        </div>
      </motion.div>

      {/* ── Stat chips ───────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatChip
          icon={<Weight className="w-4 h-4" />}
          label="kg · Chargeable"
          // Weights are stored in grams — the chip is labelled kg, so it has to
          // convert. It used to print the raw gram figure under a kg label.
          value={gramsToKg(order.chargeableWeight)}
          iconBg="bg-primary/10"
          iconColor="text-primary"
          borderColor="border-primary/[0.16]"
          delay={0.14}
        />
        <StatChip
          icon={<Ruler className="w-4 h-4" />}
          label="cm · L × B × H"
          value={
            <span className="text-[16px] font-mono tracking-tight">
              {orDash(order.length)}
              <span className="text-tertiary font-normal text-[13px]">×</span>
              {orDash(order.breadth)}
              <span className="text-tertiary font-normal text-[13px]">×</span>
              {orDash(order.height)}
            </span>
          }
          iconBg="bg-sky-500/10"
          iconColor="text-sky-500"
          borderColor="border-sky-500/[0.16]"
          delay={0.17}
        />
        <StatChip
          icon={<Package className="w-4 h-4" />}
          label={`Product${products.length !== 1 ? "s" : ""}`}
          value={products.length}
          iconBg="bg-emerald-500/10"
          iconColor="text-emerald-500"
          borderColor="border-emerald-500/[0.16]"
          delay={0.2}
        />
        <StatChip
          icon={<IndianRupee className="w-4 h-4" />}
          label="Order Value"
          value={
            <span className="text-[16px]">{formatCurrency(order.orderAmount)}</span>
          }
          iconBg="bg-amber-500/10"
          iconColor="text-amber-500"
          borderColor="border-amber-500/[0.16]"
          delay={0.23}
        />
      </div>

      {/* ── Main grid ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Delivery address */}
        <Section
          title="Delivery Address"
          icon={<MapPin className="w-3.5 h-3.5" />}
          iconBg="bg-primary/10 text-primary"
          delay={0.18}
        >
          {!deliveryAddress ? (
            <p className="text-[13px] text-muted py-1">
              No delivery address on this draft yet.
            </p>
          ) : (
          <div className="space-y-4">
            {/* Contact */}
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <User className="w-4 h-4 text-primary" />
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">
                  {deliveryAddress.contactName}
                </p>
                <p className="text-[11px] text-muted">Recipient</p>
              </div>
            </div>

            {/* Address block */}
            <div className="bg-background rounded-xl border border-border-light/70 px-4 py-3.5 space-y-2">
              <p className="text-xs text-muted leading-relaxed">
                {deliveryAddress.addressLine1}
                {deliveryAddress.addressLine2 &&
                  `, ${deliveryAddress.addressLine2}`}
              </p>
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3 h-3 text-tertiary shrink-0" />
                <p className="text-[12px] font-semibold text-foreground">
                  {deliveryAddress.city}, {deliveryAddress.state}
                  <span className="text-tertiary font-normal"> — </span>
                  {deliveryAddress.pincode}
                </p>
              </div>
              <p className="text-[11px] text-tertiary">{deliveryAddress.country}</p>
            </div>

            {/* Contact details */}
            <div className="flex flex-wrap gap-3">
              <a
                href={`tel:${deliveryAddress.phone}`}
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-background border border-border-light hover:border-primary/25 hover:bg-primary/[0.03] transition-all no-underline group"
              >
                <Phone className="w-3.5 h-3.5 text-tertiary group-hover:text-primary transition-colors" />
                <span className="text-[12px] font-semibold text-muted group-hover:text-primary transition-colors">
                  {deliveryAddress.phone}
                </span>
              </a>
              {deliveryAddress.email && (
                <a
                  href={`mailto:${deliveryAddress.email}`}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-background border border-border-light hover:border-primary/25 hover:bg-primary/[0.03] transition-all no-underline group"
                >
                  <Mail className="w-3.5 h-3.5 text-tertiary group-hover:text-primary transition-colors" />
                  <span className="text-[12px] font-semibold text-muted group-hover:text-primary transition-colors truncate max-w-[160px]">
                    {deliveryAddress.email}
                  </span>
                </a>
              )}
            </div>
          </div>
          )}
        </Section>

        {/* Charges breakdown */}
        <Section
          title="Charges Breakdown"
          icon={<IndianRupee className="w-3.5 h-3.5" />}
          iconBg="bg-accent/10 text-accent"
          delay={0.21}
        >
          {/* A draft has no rate snapshot until a courier is picked — showing
              ₹0 across the board would read as "free", so say so instead. */}
          {!order.rate && (
            <p className="text-[13px] text-muted mb-3">
              Not priced yet — charges appear once a courier is selected.
            </p>
          )}

          {/* 2×2 charge card grid */}
          <div className="grid grid-cols-2 gap-2.5 mb-4">
            <ChargeBar
              label="Forward charge"
              value={rate.forward}
              total={totalForBars}
              barClass="bg-primary"
              textClass="text-primary"
              show
            />
            <ChargeBar
              label="RTO charge"
              value={rate.rto}
              total={totalForBars}
              barClass="bg-accent"
              textClass="text-accent"
              show
            />
            <ChargeBar
              label="COD charges"
              value={rate.codCharges}
              total={totalForBars}
              barClass="bg-amber-400"
              textClass="text-amber-600"
            />
            <ChargeBar
              label="Other charges"
              value={rate.otherCharges}
              total={totalForBars}
              barClass="bg-muted"
            />
          </div>

          {/* Total + Freight row */}
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.3 }}
            className="flex gap-2.5"
          >
            {/* Total */}
            <div className="flex-1 flex items-center justify-between px-3 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-gradient-to-br from-primary/[0.08] to-primary/[0.03] border border-primary/[0.15]">
              <div>
                <p className="text-[10px] font-bold text-primary/60 uppercase tracking-[0.1em] mb-0.5">
                  Total
                </p>
                <p className="text-[10px] text-muted">All charges</p>
              </div>
              <span className="text-base sm:text-[20px] font-bold text-primary tabular-nums">
                {formatCurrency(rate.totalCharge)}
              </span>
            </div>
            {/* Freight */}
            <div className="flex-1 flex items-center justify-between px-3 py-3 sm:px-4 sm:py-3.5 rounded-xl bg-surface-muted/50 border border-border-light/60">
              <div>
                <p className="text-[10px] font-bold text-tertiary uppercase tracking-[0.1em] mb-0.5">
                  Freight
                </p>
                <p className="text-[10px] text-tertiary">By weight</p>
              </div>
              <span className="text-[15px] sm:text-[18px] font-bold text-foreground tabular-nums">
                {formatCurrency(rate.freightCharge)}
              </span>
            </div>
          </motion.div>
        </Section>
      </div>

      {/* ── Products ─────────────────────────────────────────────────────── */}
      <Section
        title="Products"
        icon={<Box className="w-3.5 h-3.5" />}
        iconBg="bg-primary/10 text-primary"
        delay={0.24}
        headerRight={
          <span className="text-[11px] font-bold text-primary bg-primary/[0.08] px-2.5 py-1 rounded-full">
            {products.length} item{products.length !== 1 ? "s" : ""}
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[360px]">
            <thead>
              <tr className="border-b border-border-light/60">
                <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4">
                  Product
                </th>
                <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4 text-right">
                  Unit Price
                </th>
                <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4 text-right">
                  Qty
                </th>
                <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 text-right">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {products.map((product, i) => (
                <motion.tr
                  key={i}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.26 + i * 0.05, duration: 0.24 }}
                  className="border-b border-border-light/40 last:border-0 group hover:bg-surface-muted/30 transition-colors"
                >
                  <td className="py-3.5 pr-4">
                    <p className="text-[13px] font-semibold text-foreground break-words">{product.name}</p>
                    {product.sku && (
                      <p className="text-[10px] text-tertiary font-mono mt-0.5">
                        SKU {product.sku}
                      </p>
                    )}
                    {product.hsn && (
                      <p className="text-[10px] text-tertiary font-mono mt-0.5">
                        HSN {product.hsn}
                      </p>
                    )}
                    {product.taxRate != null && product.taxRate > 0 && (
                      <p className="text-[10px] text-tertiary mt-0.5">
                        GST {product.taxRate}%
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 pr-4 text-right text-[12px] text-muted tabular-nums">
                    {formatCurrency(product.unitPrice)}
                  </td>
                  <td className="py-3.5 pr-4 text-right">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/[0.07] text-primary text-[11px] font-bold">
                      {product.quantity}
                    </span>
                  </td>
                  <td className="py-3.5 text-right text-[13px] font-bold text-foreground tabular-nums">
                    {formatCurrency(product.unitPrice * product.quantity)}
                  </td>
                </motion.tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border-light/60">
                <td colSpan={3} className="pt-4 text-[11px] font-semibold text-muted">
                  Order Amount
                </td>
                <td className="pt-4 text-right text-[15px] font-bold text-foreground tabular-nums">
                  {formatCurrency(order.orderAmount)}
                </td>
              </tr>
              {order.codAmount > 0 && (
                <tr>
                  <td colSpan={3} className="pt-1 text-[11px] font-semibold text-muted">
                    COD Collection Amount
                  </td>
                  <td className="pt-1 text-right text-[14px] font-bold text-amber-600 tabular-nums">
                    {formatCurrency(order.codAmount)}
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>
      </Section>

      {/* ── Bottom grid ──────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Order info / Timeline */}
        <Section
          title="Order Info"
          icon={<Package className="w-3.5 h-3.5" />}
          iconBg="bg-primary/10 text-primary"
          delay={0.28}
        >
          <div className="space-y-0">
            <InfoRow label="Order ID" value={order.orderId} mono delay={0.3} />
            <InfoRow
              label="AWB Number"
              delay={0.33}
              value={
                <span className="flex items-center gap-1.5 justify-end">
                  <span className="font-mono">{order.awb || "—"}</span>
                  {hasAwb && <CopyButton text={order.awb!} label="AWB" />}
                </span>
              }
            />
            <InfoRow label="Order Type" value={order.orderType} delay={0.36} />
            <InfoRow
              label="Payment Type"
              delay={0.39}
              value={
                <span
                  className={
                    order.paymentType === "cod" ? "text-amber-600" : "text-success"
                  }
                >
                  {order.paymentType === "cod" ? "Cash on Delivery" : "Prepaid"}
                </span>
              }
            />
            <InfoRow label="Created" value={createdDate} delay={0.42} />
            {order.shippedAt && (
              <InfoRow label="Shipped on" value={formatDate(order.shippedAt)} delay={0.45} />
            )}
            {order.deliveredAt && (
              <InfoRow
                label="Delivered on"
                delay={0.48}
                value={
                  <span className="text-success font-semibold">
                    {formatDate(order.deliveredAt)}
                  </span>
                }
              />
            )}
            {order.cancelledAt && (
              <InfoRow
                label="Cancelled on"
                delay={0.48}
                value={
                  <span className="text-error">{formatDate(order.cancelledAt)}</span>
                }
              />
            )}
          </div>
        </Section>

        {/* Package details */}
        <Section
          title="Package Details"
          icon={<Ruler className="w-3.5 h-3.5" />}
          iconBg="bg-accent/10 text-accent"
          delay={0.31}
        >
          {/* Weight */}
          <div className="grid grid-cols-2 divide-x divide-border-light border border-border-light rounded-xl overflow-hidden mb-3">
            <div className="px-3.5 py-3 sm:px-5 sm:py-4">
              <p className="text-[11px] text-muted mb-2">Actual Weight</p>
              <p className="text-lg sm:text-[22px] font-bold text-foreground tabular-nums leading-none">
                {gramsToKg(order.weight)}
                <span className="text-[13px] font-normal text-muted ml-1.5">kg</span>
              </p>
              <p className="text-[11px] text-muted mt-1 tabular-nums">{Number(order.weight) || 0} g</p>
            </div>
            <div className="px-3.5 py-3 sm:px-5 sm:py-4">
              <p className="text-[11px] text-primary/70 mb-2">Chargeable Weight</p>
              <p className="text-lg sm:text-[22px] font-bold text-primary tabular-nums leading-none">
                {gramsToKg(order.chargeableWeight)}
                <span className="text-[13px] font-normal text-primary/50 ml-1.5">kg</span>
              </p>
              <p className="text-[11px] text-primary/50 mt-1 tabular-nums">{Number(order.chargeableWeight) || 0} g</p>
            </div>
          </div>

          {/* Dimensions */}
          <div className="border border-border-light rounded-xl overflow-hidden mb-3">
            <div className="flex items-center justify-between px-5 py-2.5 bg-surface-muted/30 border-b border-border-light/60">
              <span className="text-[11px] text-muted">Dimensions (cm)</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                <BadgeCheck className="w-3.5 h-3.5" />
                Zone {rate.zone}
              </span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-border-light/60">
              {[
                { val: order.length, label: "Length" },
                { val: order.breadth, label: "Breadth" },
                { val: order.height, label: "Height" },
              ].map(({ val, label }, i) => (
                <div key={label} className="px-3 py-3 sm:px-5 sm:py-4">
                  <p className="text-[11px] text-muted mb-2">{label}</p>
                  <motion.p
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35 + i * 0.07, duration: 0.28 }}
                    className="text-lg sm:text-[22px] font-bold text-foreground tabular-nums leading-none"
                  >
                    {orDash(val)}
                    <span className="text-[13px] font-normal text-muted ml-1">cm</span>
                  </motion.p>
                </div>
              ))}
            </div>
          </div>

          {/* Freight */}
          <div className="flex items-center justify-between px-5 py-4 border border-border-light rounded-xl">
            <div>
              <p className="text-[13px] font-medium text-foreground">Freight Charge</p>
              <p className="text-[11px] text-muted mt-0.5">Based on chargeable weight</p>
            </div>
            <p className="text-[20px] font-bold text-accent tabular-nums">
              {formatCurrency(rate.freightCharge)}
            </p>
          </div>
        </Section>

        {/* B2B Boxes */}
        {order.orderType === "B2B" && order.packages && order.packages.length > 0 && (
          <Section
            title="Boxes"
            icon={<Box className="w-3.5 h-3.5" />}
            iconBg="bg-primary/10 text-primary"
            delay={0.32}
            headerRight={
              <span className="text-[11px] font-bold text-primary bg-primary/[0.08] px-2.5 py-1 rounded-full">
                {order.packages.reduce((s, p) => s + (p.quantity ?? 1), 0)} box
                {order.packages.reduce((s, p) => s + (p.quantity ?? 1), 0) !== 1 ? "es" : ""}
              </span>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[480px]">
                <thead>
                  <tr className="border-b border-border-light/60">
                    <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4">Box ID</th>
                    <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4 text-right">Qty</th>
                    <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4 text-right">Wt (kg)</th>
                    <th className="text-[10px] font-bold text-tertiary uppercase tracking-wider pb-3 pr-4 text-right">L × B × H (cm)</th>
                  </tr>
                </thead>
                <tbody>
                  {order.packages.map((pkg, i) => (
                    <tr key={i} className="border-b border-border-light/40 last:border-0">
                      <td className="py-3 pr-4 text-[13px] font-medium text-foreground">{pkg.boxId}</td>
                      <td className="py-3 pr-4 text-right">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/[0.07] text-primary text-[11px] font-bold">
                          {pkg.quantity ?? 1}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right text-[12px] text-muted tabular-nums">{pkg.weight}</td>
                      <td className="py-3 pr-4 text-right text-[12px] text-muted tabular-nums">
                        {pkg.length} × {pkg.breadth} × {pkg.height}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}
      </div>

      {/* ── RTO Address (if present) ──────────────────────────────────────── */}
      {order.rtoAddress && (
        <Section
          title="RTO / Return Address"
          icon={<RotateCcw className="w-3.5 h-3.5" />}
          iconBg="bg-error-bg text-error"
          delay={0.34}
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-full bg-error-bg flex items-center justify-center shrink-0 mt-0.5">
              <User className="w-4 h-4 text-error" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">
                {order.rtoAddress.contactName}
              </p>
              <p className="text-xs text-muted">
                {order.rtoAddress.addressLine1}
                {order.rtoAddress.addressLine2 && `, ${order.rtoAddress.addressLine2}`}
              </p>
              <p className="text-[12px] font-semibold text-foreground">
                {order.rtoAddress.city}, {order.rtoAddress.state} —{" "}
                {order.rtoAddress.pincode}
              </p>
              <a
                href={`tel:${order.rtoAddress.phone}`}
                className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-primary transition-colors no-underline"
              >
                <Phone className="w-3.5 h-3.5 text-tertiary" />
                {order.rtoAddress.phone}
              </a>
            </div>
          </div>
        </Section>
      )}
    </motion.div>
  );
}
