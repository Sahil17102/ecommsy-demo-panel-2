import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { ordersApi, type CreateOrderPayload, type DraftOrderPayload, type TrackingEvent, type OrderListParams, type BulkCreateResponse, type ShipDraftItem, type RtoRiskInput } from "@/lib/ordersApi";
import { toast } from "sonner";

export const ORDERS_QUERY_KEY = ["orders"] as const;

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => ordersApi.create(payload),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order created successfully", {
        description: `AWB: ${order.awb} — ${order.courierName ?? "Searchcraft Courier"}`,
      });
    },
    onError: (error: Error) => {
      toast.error("Failed to create order", {
        description: error.message,
      });
    },
  });
}

/**
 * RTO-risk lookup for the customer currently being entered. Advisory only —
 * the caller decides whether to render the warning. Cached briefly so debounced
 * re-renders don't re-hit the server for the same phone.
 */
export function useRtoRiskCheck(input: RtoRiskInput, enabled: boolean) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "rto-risk", input],
    queryFn: () => ordersApi.riskCheck(input),
    enabled,
    staleTime: 60_000,
  });
}

/**
 * Order list. `refetchInterval` is for views showing work in flight (the
 * Processing tab), where rows change without the user doing anything.
 */
export function useOrders(params?: OrderListParams, opts?: { refetchInterval?: number }) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "list", params],
    queryFn: () => ordersApi.getAll(params),
    placeholderData: keepPreviousData,
    refetchInterval: opts?.refetchInterval,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, id],
    queryFn: () => ordersApi.getById(id),
    enabled: !!id,
    // Poll only while the queue is actually doing something to this order
    // (booking, retrying, pickup, cancel) so the page updates itself.
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (query.state.data?.activeJob || status === "queued") return 8_000;
      return status && !["delivered", "cancelled", "rto_delivered", "lost"].includes(status) ? 30_000 : false;
    },
  });
}

export function useBulkCreateOrders() {
  const queryClient = useQueryClient();
  return useMutation<BulkCreateResponse, Error, CreateOrderPayload[]>({
    mutationFn: (orders) => ordersApi.bulkCreate(orders),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.failedCount === 0) {
        toast.success(`${result.draftCount} draft${result.draftCount !== 1 ? "s" : ""} saved`);
      } else {
        toast.warning(`${result.draftCount} saved, ${result.failedCount} failed`, {
          description: "Check the results below for per-row errors.",
        });
      }
    },
    onError: (error) => {
      toast.error("Bulk upload failed", { description: error.message });
    },
  });
}

export function useBulkManifest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.bulkManifest(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      // queued === 0 means every row was already in flight or not eligible —
      // saying "requested for 0 orders" would read like a success.
      if (result.queued === 0) {
        toast.info("Nothing new to request", {
          description: `${result.skipped} order${result.skipped !== 1 ? "s were" : " was"} already being picked up, or not ready yet.`,
        });
        return;
      }
      toast.success(`Pickup requested for ${result.queued} order${result.queued !== 1 ? "s" : ""}`, {
        description: result.skipped > 0
          ? `${result.skipped} skipped (already in progress or not ready). Runs in the background.`
          : "Handed to the queue — couriers are being requested for pickup.",
      });
    },
    onError: (error: Error) => {
      toast.error("Could not request pickup", { description: error.message });
    },
  });
}

export function useManifestOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.manifestOrders(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.errors.length > 0) {
        // Partial success (total failure now returns a non-2xx → onError).
        toast.warning(`Pickup requested for ${result.ordersProcessed}, ${result.errors.length} failed`, {
          description: result.errors[0]?.error,
        });
      } else {
        toast.success(`Pickup requested for ${result.ordersProcessed} order(s)`, {
          description: "Handed to the courier for pickup",
        });
      }
    },
    onError: (error: Error) => {
      toast.error("Pickup request failed", { description: error.message });
    },
  });
}

// ── Drafts ──

/** Save a single order as a draft (not booked). */
export function useSaveDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: DraftOrderPayload) => ordersApi.saveDraft(payload),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order saved", { description: `Order ${order.orderId} — book it anytime from Orders → New Orders.` });
    },
    onError: (error: Error) => {
      toast.error("Could not save order", { description: error.message });
    },
  });
}

/** Edit an existing draft (stays a draft). */
export function useUpdateDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: DraftOrderPayload }) => ordersApi.updateDraft(id, payload),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order updated", { description: `Order ${order.orderId}` });
    },
    onError: (error: Error) => {
      toast.error("Could not update order", { description: error.message });
    },
  });
}

/** Book a single draft immediately (synchronous). */
export function useBookDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => ordersApi.bookDraft(id),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order booked", { description: `AWB: ${order.awb} — ${order.courierName ?? "Searchcraft Courier"}` });
    },
    onError: (error: Error) => {
      toast.error("Could not book draft", { description: error.message });
    },
  });
}

/** Queue many drafts for asynchronous booking by the background worker. */
export function useBookDrafts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.bookDrafts(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.queued === 0) {
        toast.info("Nothing new to book", {
          description: `${result.skipped} draft${result.skipped !== 1 ? "s are" : " is"} already being booked, or incomplete.`,
        });
        return;
      }
      toast.success(`${result.queued} draft${result.queued !== 1 ? "s" : ""} queued for booking`, {
        description: result.skipped > 0
          ? `${result.skipped} skipped (already in progress, booked, or incomplete). Booking runs in the background.`
          : "Booking runs in the background — statuses will update shortly.",
      });
    },
    onError: (error: Error) => {
      toast.error("Could not queue drafts", { description: error.message });
    },
  });
}

/** Ship selected drafts with the couriers the seller chose. */
export function useShipDrafts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (items: ShipDraftItem[]) => ordersApi.shipDrafts(items),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success(`${result.queued} order${result.queued !== 1 ? "s" : ""} queued for booking`, {
        description: result.failedCount > 0
          ? `${result.failedCount} couldn't be prepared. Booking runs in the background.`
          : "Couriers assigned — booking runs in the background.",
      });
    },
    onError: (error: Error) => {
      toast.error("Could not book & ship drafts", { description: error.message });
    },
  });
}

/** Bulk cancel selected orders (queued). */
export function useBulkCancel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.bulkCancel(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.queued === 0) {
        toast.info("Nothing new to cancel", {
          description: `${result.skipped} order${result.skipped !== 1 ? "s are" : " is"} already being cancelled, or can no longer be cancelled.`,
        });
        return;
      }
      toast.success(`${result.queued} order${result.queued !== 1 ? "s" : ""} queued for cancellation`, {
        description: result.skipped > 0 ? `${result.skipped} skipped (already in progress or not cancellable).` : undefined,
      });
    },
    onError: (error: Error) => {
      toast.error("Could not cancel orders", { description: error.message });
    },
  });
}

/** Retry orders whose booking failed (Failed tab). */
export function useRetryFailed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.retryFailed(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.queued === 0) {
        toast.info("Nothing to retry", {
          description: `${result.skipped} order${result.skipped !== 1 ? "s are" : " is"} already being retried, or need details filled in first.`,
        });
        return;
      }
      toast.success(`${result.queued} order${result.queued !== 1 ? "s" : ""} queued for another attempt`, {
        description: result.skipped > 0
          ? `${result.skipped} skipped — open them and fix the missing details first.`
          : "Booking runs in the background — watch the Processing tab.",
      });
    },
    onError: (error: Error) => {
      toast.error("Could not retry", { description: error.message });
    },
  });
}

/**
 * Booking journey for one order. Only fetched when the logs drawer is open —
 * the payload carries full courier request/response bodies.
 */
export function useOrderLogs(id: string | null) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "logs", id],
    queryFn: () => ordersApi.getLogs(id!),
    enabled: !!id,
    staleTime: 15_000,
  });
}

export function useDeleteDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => ordersApi.deleteDraft(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order deleted");
    },
    onError: (error: Error) => {
      toast.error("Could not delete draft", { description: error.message });
    },
  });
}

export function useCancelOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => ordersApi.cancelOrder(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order cancelled");
    },
    onError: (error: Error) => {
      toast.error("Cancel failed", { description: error.message });
    },
  });
}

/**
 * Unassign an order's AWB. The order survives — it lands back in New Orders
 * with no courier and no rate, so the seller re-ships it through the usual
 * courier-selection flow.
 */
export function useUnassignAwb() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => ordersApi.unassignAwb(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("AWB unassigned", {
        description: "The order is back in New Orders — pick a courier to ship it again.",
      });
    },
    onError: (error: Error) => {
      toast.error("Could not unassign the AWB", { description: error.message });
    },
  });
}

// ── Bulk documents ──

/**
 * Bulk label / invoice / manifest download.
 *
 * Each returns one PDF with a page per selected order. Unbooked orders have no
 * AWB and no label, so the label download reports what it skipped rather than
 * quietly handing over a shorter stack.
 */
export function useBulkDocuments() {
  const labels = useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.downloadBulkLabels(orderIds),
    onSuccess: ({ count, skipped }) => {
      if (skipped.length > 0) {
        toast.warning(`${count} label${count !== 1 ? "s" : ""} downloaded`, {
          description: `${skipped.length} order${skipped.length !== 1 ? "s were" : " was"} skipped — no AWB yet: ${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? "…" : ""}`,
        });
        return;
      }
      toast.success(`${count} label${count !== 1 ? "s" : ""} downloaded`);
    },
    onError: (error: Error) => toast.error("Could not download labels", { description: error.message }),
  });

  const labelsA4 = useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.downloadBulkLabels(orderIds, "a4"),
    onSuccess: ({ count }) => toast.success(`${count} A4 label${count !== 1 ? "s" : ""} downloaded`),
    onError: (error: Error) => toast.error("Could not download A4 labels", { description: error.message }),
  });

  const invoices = useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.downloadBulkInvoices(orderIds),
    onSuccess: ({ count }) => toast.success(`${count} invoice${count !== 1 ? "s" : ""} downloaded`),
    onError: (error: Error) => toast.error("Could not download invoices", { description: error.message }),
  });

  const manifests = useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.downloadManifest(orderIds),
    onSuccess: (_data, orderIds) =>
      toast.success(`Manifest downloaded for ${orderIds.length} shipment${orderIds.length !== 1 ? "s" : ""}`, {
        description: "One sheet per courier, ready for that courier's pickup executive to sign.",
      }),
    onError: (error: Error) => toast.error("Could not download the manifest", { description: error.message }),
  });

  return { labels, labelsA4, invoices, manifests };
}

// ── Seller tags ──

export function useTagOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderIds, add, remove }: { orderIds: string[]; add?: string[]; remove?: string[] }) =>
      ordersApi.tagOrders(orderIds, { add, remove }),
    onSuccess: (updated, { add, remove }) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      const what = add?.length ? `Tagged ${updated}` : `Untagged ${updated}`;
      toast.success(`${what} order${updated !== 1 ? "s" : ""}`, {
        description: (add?.length ? add : remove)?.join(", "),
      });
    },
    onError: (error: Error) => toast.error("Could not update tags", { description: error.message }),
  });
}

export function useSetOrderTags() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, tags }: { id: string; tags: string[] }) => ordersApi.setOrderTags(id, tags),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Tags updated");
    },
    onError: (error: Error) => toast.error("Could not update tags", { description: error.message }),
  });
}

export function useOrderTracking(id: string) {
  return useQuery<TrackingEvent[]>({
    queryKey: [...ORDERS_QUERY_KEY, "tracking", id],
    queryFn: () => ordersApi.getTracking(id),
    enabled: !!id,
    refetchInterval: 30_000,
  });
}

// ── NDR ──

export function useNdrOrders(params: { page?: number; limit?: number; search?: string; sortField?: string; sortOrder?: string } = {}) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "ndr", params],
    queryFn: () => ordersApi.listNdr(params),
  });
}

export function useNdrAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; action: "reattempt" | "rto" | "reschedule"; remarks?: string }) =>
      ordersApi.takeNdrAction(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("NDR action submitted");
    },
    onError: (error: Error) => {
      toast.error("NDR action failed", { description: error.message });
    },
  });
}

// ── RTO ──

export function useRtoOrders(params: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string } = {}) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "rto", params],
    queryFn: () => ordersApi.listRto(params),
  });
}
