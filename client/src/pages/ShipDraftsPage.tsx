import { useEffect, useMemo, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { Tag, Select, Button, Alert, Tooltip, Modal, Progress } from "antd";
import { ArrowLeft, Truck, MapPin, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { Order } from "@/lib/ordersTypes";
import { ordersApi, type ShipDraftItem } from "@/lib/ordersApi";
import type { AvailableCourier } from "@/lib/ratesApi";
import { useShipDrafts } from "@/queries/useOrders";
import { ResponsiveTable, type ResponsiveColumnsType } from "@/components/common";
import { formatCurrency } from "@/lib/utils";

type RowState = {
  order: Order;
  status: "loading" | "ready" | "unserviceable" | "error";
  couriers: AvailableCourier[];
  selectedCourierId?: string;
  note?: string;
};

/**
 * Ship drafts: the seller picked drafts on the Orders page; here we fetch the
 * serviceable couriers per draft (grouped, one batch call), default to the
 * cheapest, and let them change any before booking. Confirming attaches the
 * chosen courier to each draft and queues booking — wallet is debited only when
 * the queue actually books each order.
 */
export function ShipDraftsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialOrders = (location.state as { orders?: Order[] } | null)?.orders ?? [];
  const shipDrafts = useShipDrafts();

  const [rows, setRows] = useState<RowState[]>(
    () => initialOrders.map((order) => ({ order, status: "loading", couriers: [] })),
  );
  const [fetched, setFetched] = useState(false);
  /** The seller's "one courier for the whole batch" pick, if they made one. */
  const [bulkCourierId, setBulkCourierId] = useState<string | undefined>();

  // No orders passed in → bounce back to drafts.
  useEffect(() => {
    if (initialOrders.length === 0) navigate("/orders?status=draft", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch couriers for every draft in ONE batch call.
  //
  // We send ONLY order ids: the server resolves each order's pickup pincode,
  // destination, weight and dims from the DB. Previously this page resolved the
  // pickup client-side from a SECOND query (usePickupAddresses) — if that query
  // hadn't resolved (or had errored) the page sent origin:"" for every row, the
  // strict validator rejected the whole batch, and because `fetched` latched on
  // the first pass it never recovered. That's what made it fail intermittently.
  useEffect(() => {
    if (fetched || initialOrders.length === 0) return;
    setFetched(true);

    (async () => {
      try {
        const results = await ordersApi.draftRates(initialOrders.map((o) => o.id));
        const byId = new Map(results.map((r) => [r.orderId, r]));
        setRows(
          initialOrders.map((order) => {
            const res = byId.get(order.id);
            if (res?.error) return { order, status: "error", couriers: [], note: res.error };
            const couriers = (res?.couriers ?? []).slice().sort((a, b) => a.rate.totalCharge - b.rate.totalCharge);
            if (couriers.length === 0) return { order, status: "unserviceable", couriers: [], note: "No courier serviceable for this route" };
            return { order, status: "ready", couriers, selectedCourierId: couriers[0].courierId };
          }),
        );
      } catch (err) {
        // The server now returns per-row reasons and never fails the batch over a
        // single bad row, so reaching here means the REQUEST itself failed
        // (network / timeout / server error). Show the actual reason — never a
        // vague "please retry" that hides what went wrong.
        const e = err as { validationErrors?: Array<{ msg?: string }>; message?: string; code?: string };
        const readable =
          e.code === "ECONNABORTED"
            ? "Pricing took too long to respond. Try again, or ship fewer orders at once."
            : Array.isArray(e.validationErrors) && e.validationErrors.length
              ? (e.validationErrors[0]?.msg ?? "Some order fields are invalid.")
              : (e.message || "Couldn't reach the pricing service.");
        toast.error("Could not fetch couriers", { description: readable });
        setRows((prev) => prev.map((r) => ({ ...r, status: "error", note: readable })));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetched, initialOrders]);

  const setCourier = (orderId: string, courierId: string) => {
    // A per-row tweak means the batch is no longer all one courier.
    setBulkCourierId(undefined);
    setRows((prev) => prev.map((r) => (r.order.id === orderId ? { ...r, selectedCourierId: courierId } : r)));
  };

  const readyRows = useMemo(
    () => rows.filter((r) => r.status === "ready" && r.selectedCourierId),
    [rows],
  );
  const totalShipping = useMemo(
    () =>
      readyRows.reduce((sum, r) => {
        const c = r.couriers.find((x) => x.courierId === r.selectedCourierId);
        return sum + (c?.rate.totalCharge ?? 0);
      }, 0),
    [readyRows],
  );
  const stillLoading = rows.some((r) => r.status === "loading");

  // Every courier that can carry at least one ready order, with how many of
  // them it covers and what those rows would cost on it — so setting the whole
  // batch is one pick instead of twenty dropdowns.
  //
  // Deliberately the UNION, not the intersection: offering only couriers
  // serviceable for EVERY order emptied this control the moment a single
  // address was covered by one carrier alone, which put the seller straight
  // back to editing row by row. A partly-serviceable courier is applied where
  // it can be, and the rows it can't reach fall back to their own cheapest.
  const courierForAllOptions = useMemo(() => {
    const byId = new Map<string, { courier: AvailableCourier; covered: number; total: number }>();
    for (const r of readyRows) {
      for (const c of r.couriers) {
        const entry = byId.get(c.courierId) ?? { courier: c, covered: 0, total: 0 };
        entry.covered += 1;
        entry.total += c.rate.totalCharge;
        byId.set(c.courierId, entry);
      }
    }
    // Widest coverage first, then cheapest across the orders it covers.
    return [...byId.values()].sort((a, b) => b.covered - a.covered || a.total - b.total);
  }, [readyRows]);

  /** Rows are sorted cheapest-first, so index 0 is each order's own best rate. */
  const cheapestCourierId = (r: RowState) => r.couriers[0]?.courierId;

  const isCustomised = readyRows.some((r) => r.selectedCourierId !== cheapestCourierId(r));

  // What the current batch pick actually did — a partial courier silently
  // leaving some rows on a different carrier would be a nasty surprise at the
  // wallet, so it's spelled out under the control.
  const bulkSummary = useMemo(() => {
    if (!bulkCourierId) return null;
    const opt = courierForAllOptions.find((o) => o.courier.courierId === bulkCourierId);
    if (!opt) return null;
    const skipped = readyRows.length - opt.covered;
    return skipped > 0
      ? `${opt.courier.name} applied to ${opt.covered} of ${readyRows.length} orders · ${skipped} not serviceable on it, kept their cheapest`
      : `${opt.courier.name} applied to all ${opt.covered} order${opt.covered !== 1 ? "s" : ""}`;
  }, [bulkCourierId, courierForAllOptions, readyRows.length]);

  /** Cleared → every order falls back to its own cheapest, the page default. */
  function applyCourierToAll(courierId?: string) {
    setBulkCourierId(courierId);
    setRows((prev) =>
      prev.map((r) => {
        if (r.status !== "ready") return r;
        // Rows the chosen courier can't serve go back to their own cheapest, so
        // the batch never keeps a stale pick from an earlier selection.
        if (!courierId || !r.couriers.some((c) => c.courierId === courierId)) {
          return { ...r, selectedCourierId: cheapestCourierId(r) };
        }
        return { ...r, selectedCourierId: courierId };
      }),
    );
  }

  async function handleShip() {
    const items: ShipDraftItem[] = [];
    for (const r of readyRows) {
      const c = r.couriers.find((x) => x.courierId === r.selectedCourierId);
      if (!c) continue;
      items.push({
        orderId: r.order.id,
        courierId: c.courierId,
        chargeableWeight: c.chargeableWeight,
        rate: {
          forward: c.rate.forward,
          rto: c.rate.rto,
          codCharges: c.rate.codCharges,
          otherCharges: c.rate.otherCharges,
          freightCharge: c.rate.freightCharge,
          totalCharge: c.rate.totalCharge,
          zone: c.zone.code,
        },
      });
    }
    if (items.length === 0) return;
    try {
      await shipDrafts.mutateAsync(items);
      navigate("/orders?status=queued");
    } catch {
      // toast handled in the hook
    }
  }

  const columns: ResponsiveColumnsType<RowState> = [
    {
      title: "Order", key: "order", width: 180,
      render: (_: unknown, r: RowState) => (
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground truncate">{r.order.orderId}</div>
          <div className="text-xs text-muted truncate">{r.order.deliveryAddress?.contactName || "—"}</div>
        </div>
      ),
    },
    {
      title: "Route", key: "route", width: 240,
      render: (_: unknown, r: RowState) => (
        <div className="text-xs">
          <div className="text-foreground truncate">
            <MapPin size={11} className="inline -mt-0.5 mr-1" />
            {r.order.deliveryAddress?.city}, {r.order.deliveryAddress?.state} · {r.order.deliveryAddress?.pincode}
          </div>
          <div className="text-muted">{r.order.paymentType?.toUpperCase()} · {formatCurrency(r.order.orderAmount)}</div>
        </div>
      ),
    },
    {
      title: "Courier", key: "courier", width: 300,
      render: (_: unknown, r: RowState) => {
        if (r.status === "loading") return <span className="text-xs text-muted"><Loader2 size={12} className="inline animate-spin mr-1" />Finding couriers…</span>;
        if (r.status !== "ready") {
          return (
            <div className="flex items-start gap-1.5 text-xs text-amber-600 leading-snug">
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>{r.note}</span>
            </div>
          );
        }
        return (
          <Select
            size="small"
            value={r.selectedCourierId}
            onChange={(v) => setCourier(r.order.id, v)}
            className="w-full"
            options={r.couriers.map((c) => ({
              value: c.courierId,
              label: `${c.name} — ${formatCurrency(c.rate.totalCharge)}`,
            }))}
          />
        );
      },
    },
    {
      title: "Shipping", key: "shipping", width: 110, align: "right" as const,
      render: (_: unknown, r: RowState) => {
        const c = r.couriers.find((x) => x.courierId === r.selectedCourierId);
        return c
          ? <span className="text-xs font-medium tabular-nums text-primary">{formatCurrency(c.rate.totalCharge)}</span>
          : <span className="text-xs text-muted">—</span>;
      },
    },
    {
      title: "Status", key: "status", width: 120,
      render: (_: unknown, r: RowState) =>
        r.status === "ready" ? <Tag color="green">Ready</Tag>
          : r.status === "loading" ? <Tag color="processing">…</Tag>
            : r.status === "unserviceable" ? <Tag color="red">Unserviceable</Tag>
              : <Tag color="orange">Error</Tag>,
    },
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <Modal open={stillLoading || shipDrafts.isPending} closable={false} footer={null} centered maskClosable={false}>
        <div className="py-5 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
          <h3 className="font-semibold text-foreground">
            {stillLoading ? "Fetching live courier rates" : `Booking ${readyRows.length} shipments`}
          </h3>
          <p className="text-sm text-muted">Please keep this window open. Each shipment is being processed.</p>
          <Progress percent={stillLoading ? 40 : 80} status="active" showInfo={false} />
        </div>
      </Modal>
      <button onClick={() => navigate("/orders?status=draft")} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
        <ArrowLeft size={14} /> Back to new orders
      </button>

      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground">Book &amp; Ship {initialOrders.length} new order{initialOrders.length !== 1 ? "s" : ""}</h1>
          <p className="text-xs text-muted mt-0.5">Pick a courier for each order, then book. Your wallet is charged only when each order is booked.</p>
        </div>
        <Tooltip title={readyRows.length === 0 ? "No orders are ready" : "Assign couriers and book"}>
          <Button
            type="primary"
            icon={<Truck size={14} />}
            onClick={handleShip}
            loading={shipDrafts.isPending}
            disabled={readyRows.length === 0 || stillLoading}
          >
            Book &amp; Ship {readyRows.length || ""} · {formatCurrency(totalShipping)}
          </Button>
        </Tooltip>
      </div>

      {/* Set the whole batch in one place — one courier for every order,
          instead of touching each row's dropdown. */}
      <div className="px-3.5 py-3 rounded-xl bg-surface-muted/60 border border-border-light">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex items-center gap-2 min-w-0">
            <Truck size={14} className="text-primary shrink-0" />
            <span className="text-xs font-semibold text-foreground shrink-0">Courier for all</span>
            <Select
              size="small"
              className="min-w-[320px]"
              value={bulkCourierId}
              onChange={applyCourierToAll}
              allowClear
              showSearch
              optionFilterProp="title"
              disabled={courierForAllOptions.length === 0 || shipDrafts.isPending}
              placeholder={stillLoading ? "Pricing…" : "Cheapest for each order"}
              options={courierForAllOptions.map(({ courier, covered, total }) => ({
                value: courier.courierId,
                title: courier.name,
                label: (
                  <span className="flex items-center gap-1.5">
                    <span className="truncate">{courier.name}</span>
                    {covered < readyRows.length && (
                      <span className="shrink-0 text-[10px] text-amber-600">
                        {covered}/{readyRows.length}
                      </span>
                    )}
                    <span className="ml-auto shrink-0 tabular-nums text-muted">
                      {formatCurrency(total)}
                    </span>
                  </span>
                ),
              }))}
            />
          </div>

          {isCustomised && (
            <button
              type="button"
              onClick={() => applyCourierToAll(undefined)}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              Reset to cheapest per order
            </button>
          )}
        </div>

        {bulkSummary && (
          <p className="text-[11px] text-muted mt-2">{bulkSummary}</p>
        )}
        {!stillLoading && courierForAllOptions.length === 0 && readyRows.length > 0 && (
          <p className="text-[11px] text-muted mt-2">
            No courier is available for these orders yet — pick per row below.
          </p>
        )}
      </div>

      {rows.some((r) => r.status === "unserviceable" || r.status === "error") && (
        <Alert type="warning" showIcon
          message="Some orders have no serviceable courier"
          description="Those rows are skipped. You can edit their address/weight from New Orders and try again."
        />
      )}

      <ResponsiveTable<RowState>
        size="small"
        rowKey={(r) => r.order.id}
        dataSource={rows}
        columns={columns}
        pagination={{ pageSize: 25, showSizeChanger: false }}
        rowClassName={(r) => (r.status === "unserviceable" || r.status === "error" ? "bg-amber-500/[0.06]" : "")}
      />
    </motion.div>
  );
}

export default ShipDraftsPage;
