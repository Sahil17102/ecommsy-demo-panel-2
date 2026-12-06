import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Plus, Loader2, AlertTriangle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  usePickupAddresses,
  useCreatePickupAddress,
  useUpdatePickupAddress,
  useDeletePickupAddress,
  useSetPrimaryAddress,
} from "./queries";
import type { PickupAddress, PickupAddressFormValues } from "./types";
import { AddressList } from "./components/AddressList";
import { AddressFormDrawer } from "./components/AddressFormDrawer";

export default function PickupAddressesPage() {
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<PickupAddress | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<PickupAddress | null>(null);

  const { data: addresses = [], isLoading } = usePickupAddresses();
  const createMutation = useCreatePickupAddress();
  const updateMutation = useUpdatePickupAddress();
  const deleteMutation = useDeletePickupAddress();
  const setPrimaryMutation = useSetPrimaryAddress();

  const openDrawer = useCallback((address?: PickupAddress) => {
    setEditingAddress(address ?? null);
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setEditingAddress(null);
  }, []);

  const handleSubmit = useCallback(
    async (data: PickupAddressFormValues) => {
      try {
        if (editingAddress) {
          await updateMutation.mutateAsync({ id: editingAddress.id, data });
          toast.success("Address updated successfully");
        } else {
          await createMutation.mutateAsync(data);
          toast.success("Address added successfully");
        }
        closeDrawer();
      } catch (err: any) {
        const message =
          err?.response?.data?.message ||
          err?.message ||
          "Something went wrong. Please try again.";
        toast.error(message);
      }
    },
    [editingAddress, createMutation, updateMutation, closeDrawer],
  );

  // The card's action menu closes as soon as Delete is clicked, so a
  // "click delete again to confirm" prompt had no button left to click —
  // confirmation happens in a modal instead.
  const requestDelete = useCallback(
    (id: string) => {
      const target = addresses.find((a) => a.id === id);
      if (target) setDeleteTarget(target);
    },
    [addresses],
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      toast.success("Address deleted successfully");
    } catch (err: any) {
      const message =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to delete address";
      toast.error(message);
    }
  }, [deleteTarget, deleteMutation]);

  const handleSetPrimary = useCallback(
    async (id: string) => {
      try {
        await setPrimaryMutation.mutateAsync(id);
        toast.success("Primary address updated");
      } catch (err: any) {
        const message =
          err?.response?.data?.message ||
          err?.message ||
          "Failed to set primary address";
        toast.error(message);
      }
    },
    [setPrimaryMutation],
  );

  return (
    <div className="mx-auto max-w-5xl">
      {/* Page Header */}
      <div className="flex items-center justify-between mb-6 animate-fade-in-up">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => navigate("/settings")}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-primary hover:bg-primary/[0.06] transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-foreground">
              Manage Pickup Addresses
            </h1>
            <p className="text-xs text-muted">
              Add and manage your pickup and RTO locations
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openDrawer()}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-accent to-accent-hover shadow-lg shadow-orange-500/20 hover:shadow-xl hover:shadow-orange-500/25 transition-shadow"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add Address</span>
        </button>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 text-primary animate-spin" />
        </div>
      ) : (
        <AddressList
          addresses={addresses}
          onAdd={() => openDrawer()}
          onEdit={openDrawer}
          onDelete={requestDelete}
          onSetPrimary={handleSetPrimary}
        />
      )}

      {/* Delete confirmation modal */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={() => !deleteMutation.isPending && setDeleteTarget(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-sm rounded-xl bg-background-elevated p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <h3 className="text-base font-bold text-foreground">
                  Delete pickup address
                </h3>
              </div>
              <p className="text-sm text-muted">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-foreground">
                  {deleteTarget.nickname}
                </span>
                ? You will no longer be able to book shipments from this
                location.
              </p>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleteMutation.isPending}
                  className="rounded-lg border border-border-light px-3 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={deleteMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
                >
                  {deleteMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Address Form Drawer */}
      <AddressFormDrawer
        isOpen={drawerOpen}
        onClose={closeDrawer}
        onSubmit={handleSubmit}
        editingAddress={editingAddress}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
      />
    </div>
  );
}
