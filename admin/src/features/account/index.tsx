import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Input, Modal } from "antd";
import { toast } from "sonner";
import {
  UserCircle2,
  Mail,
  Phone,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Save,
  Loader2,
  Building2,
  AlertTriangle,
  Users,
  ChevronRight,
  Check,
  BadgeCheck,
  Lock,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { useChangePassword, useLogout } from "@/features/auth/queries";
import { useNavigate } from "react-router-dom";
import AssignedSellersModal from "./AssignedSellersModal";

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z.string().min(8, "Use at least 8 characters"),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

type PasswordFormValues = z.infer<typeof passwordSchema>;

/* ── Password strength helpers ── */

interface PasswordRule {
  label: string;
  test: (v: string) => boolean;
}

const RULES: PasswordRule[] = [
  { label: "At least 8 characters", test: (v) => v.length >= 8 },
  { label: "A lowercase & uppercase letter", test: (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) },
  { label: "A number", test: (v) => /\d/.test(v) },
  { label: "A symbol (!@#$…)", test: (v) => /[^A-Za-z0-9]/.test(v) },
];

const STRENGTH = [
  { label: "Too weak", color: "#DC2626", track: "20%" },
  { label: "Weak", color: "#F97316", track: "40%" },
  { label: "Fair", color: "#EAB308", track: "60%" },
  { label: "Good", color: "#3B82F6", track: "80%" },
  { label: "Strong", color: "#16A34A", track: "100%" },
] as const;

function scorePassword(v: string): number {
  if (!v) return 0;
  return RULES.reduce((n, r) => n + (r.test(v) ? 1 : 0), 0);
}

export default function AccountSettingsPage() {
  const { user } = useAuth();
  const changePassword = useChangePassword();
  const logoutMutation = useLogout();
  const navigate = useNavigate();

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [showSellersModal, setShowSellersModal] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    mode: "onChange",
  });

  const newPasswordValue = watch("newPassword");
  const score = useMemo(() => scorePassword(newPasswordValue), [newPasswordValue]);
  const strength = STRENGTH[Math.max(0, score - 1)] ?? STRENGTH[0];

  const onSubmit = async (values: PasswordFormValues) => {
    try {
      await changePassword.mutateAsync({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      reset();
      setShowSignOutModal(true);
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        "Failed to update password";
      toast.error(msg);
    }
  };

  const handleSignOutNow = async () => {
    await logoutMutation.mutateAsync();
    navigate("/login");
  };

  if (!user) return null;

  const isStaffAdmin = user.role === "admin";
  const sellerCount = user.assignedSellerIds.length;
  const permissionCount = user.permissions?.length ?? 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-5"
    >
      <PageHeader
        icon={UserCircle2}
        title="My Account"
        subtitle="Your profile and security settings."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* ── Left: profile card ── */}
        <div className="space-y-4">
          <section className="relative overflow-hidden rounded-2xl border border-border-light bg-background-elevated shadow-soft">
            {/* Brand cover strip */}
            <div className="h-20 bg-gradient-to-r from-primary via-secondary to-accent" />

            <div className="px-5 pb-5 -mt-10">
              <div className="flex flex-col items-center text-center">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-primary to-accent text-white text-2xl font-bold flex items-center justify-center ring-4 ring-background-elevated shadow-md">
                  {(user.name ?? user.email ?? "?")
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase())
                    .join("")}
                </div>
                <h3 className="mt-3 text-lg font-semibold text-foreground font-display">
                  {user.name ?? "Unnamed"}
                </h3>
                {user.designation && (
                  <p className="text-xs text-muted mt-0.5">{user.designation}</p>
                )}
                <span
                  className={`mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                    user.role === "superadmin"
                      ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  <ShieldCheck size={11} />
                  {user.role === "superadmin"
                    ? "Superadmin"
                    : user.roleLabel ?? "Team member"}
                </span>
              </div>

              {/* Stat tiles */}
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!isStaffAdmin || sellerCount === 0}
                  onClick={() => setShowSellersModal(true)}
                  className={`group flex flex-col items-start rounded-xl border border-border-light bg-surface-muted px-3 py-2.5 text-left transition-all ${
                    isStaffAdmin && sellerCount > 0
                      ? "hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
                      : "cursor-default"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-muted">
                    <Users size={12} />
                    <span className="text-[10px] font-medium uppercase tracking-wide">
                      Sellers
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1">
                    <span className="text-xl font-bold text-foreground leading-none">
                      {user.role === "superadmin" ? "All" : sellerCount}
                    </span>
                    {isStaffAdmin && sellerCount > 0 && (
                      <ChevronRight
                        size={14}
                        className="text-primary opacity-0 -translate-x-1 transition-all group-hover:opacity-100 group-hover:translate-x-0"
                      />
                    )}
                  </div>
                </button>

                <div className="flex flex-col items-start rounded-xl border border-border-light bg-surface-muted px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-muted">
                    <KeyRound size={12} />
                    <span className="text-[10px] font-medium uppercase tracking-wide">
                      {user.role === "superadmin" ? "Access" : "Permissions"}
                    </span>
                  </div>
                  <span className="mt-1 text-xl font-bold text-foreground leading-none">
                    {user.role === "superadmin" ? "Full" : permissionCount}
                  </span>
                </div>
              </div>

              {/* Contact details */}
              <ul className="mt-4 space-y-2.5">
                {user.email && (
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 shrink-0 rounded-lg bg-surface-muted flex items-center justify-center">
                      <Mail size={13} className="text-primary" />
                    </span>
                    <span className="text-xs text-foreground truncate">{user.email}</span>
                  </li>
                )}
                {user.phone && (
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 shrink-0 rounded-lg bg-surface-muted flex items-center justify-center">
                      <Phone size={13} className="text-primary" />
                    </span>
                    <span className="text-xs text-foreground">{user.phone}</span>
                  </li>
                )}
                <li className="flex items-center gap-2.5">
                  <span className="w-7 h-7 shrink-0 rounded-lg bg-surface-muted flex items-center justify-center">
                    <BadgeCheck size={13} className={user.isVerified ? "text-success" : "text-muted"} />
                  </span>
                  <span className="text-xs text-foreground">
                    {user.isVerified ? "Verified account" : "Unverified account"}
                  </span>
                </li>
              </ul>

              {isStaffAdmin && sellerCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSellersModal(true)}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 h-9 rounded-xl border border-primary/30 bg-primary/5 text-primary text-xs font-semibold transition-colors hover:bg-primary/10"
                >
                  <Building2 size={13} />
                  View assigned sellers
                </button>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-border-light bg-surface-muted p-4">
            <p className="text-[11px] text-muted leading-relaxed">
              Your name, email, and phone can only be updated by a superadmin.
              Need a change? Reach out to your administrator.
            </p>
          </section>
        </div>

        {/* ── Right: password change form ── */}
        <div className="lg:col-span-2">
          <section className="rounded-2xl border border-border-light bg-background-elevated p-5 sm:p-6 shadow-soft">
            <div className="flex items-start gap-3 mb-5">
              <span className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-sm">
                <Lock size={16} className="text-white" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-foreground">Change password</h2>
                <p className="text-[11px] text-muted mt-0.5">
                  Pick a strong password — at least 8 characters with a mix of
                  letters, numbers, and symbols.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 max-w-md">
              <div>
                <label className="text-[11px] font-medium text-muted block mb-1.5">
                  Current password <span className="text-danger">*</span>
                </label>
                <Controller
                  control={control}
                  name="currentPassword"
                  render={({ field }) => (
                    <Input
                      size="middle"
                      type={showCurrent ? "text" : "password"}
                      placeholder="Enter your current password"
                      status={errors.currentPassword ? "error" : undefined}
                      suffix={
                        <button
                          type="button"
                          onClick={() => setShowCurrent((v) => !v)}
                          className="text-muted hover:text-foreground transition-colors"
                          aria-label={showCurrent ? "Hide password" : "Show password"}
                        >
                          {showCurrent ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      }
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />
                {errors.currentPassword && (
                  <p className="text-[10px] text-danger mt-1">
                    {errors.currentPassword.message}
                  </p>
                )}
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted block mb-1.5">
                  New password <span className="text-danger">*</span>
                </label>
                <Controller
                  control={control}
                  name="newPassword"
                  render={({ field }) => (
                    <Input
                      size="middle"
                      type={showNew ? "text" : "password"}
                      placeholder="At least 8 characters"
                      status={errors.newPassword ? "error" : undefined}
                      suffix={
                        <button
                          type="button"
                          onClick={() => setShowNew((v) => !v)}
                          className="text-muted hover:text-foreground transition-colors"
                          aria-label={showNew ? "Hide password" : "Show password"}
                        >
                          {showNew ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      }
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />

                {/* Strength meter + requirement checklist */}
                {newPasswordValue && (
                  <div className="mt-2.5 space-y-2.5">
                    <div>
                      <div className="h-1.5 w-full rounded-full bg-border-light overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: strength.track, backgroundColor: strength.color }}
                        />
                      </div>
                      <p
                        className="text-[10px] font-medium mt-1"
                        style={{ color: strength.color }}
                      >
                        {strength.label}
                      </p>
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {RULES.map((rule) => {
                        const ok = rule.test(newPasswordValue);
                        return (
                          <li
                            key={rule.label}
                            className={`flex items-center gap-1.5 text-[10px] transition-colors ${
                              ok ? "text-success" : "text-muted"
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                                ok ? "bg-success/15" : "bg-surface-muted"
                              }`}
                            >
                              {ok && <Check size={9} strokeWidth={3} />}
                            </span>
                            {rule.label}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {errors.newPassword && (
                  <p className="text-[10px] text-danger mt-1">{errors.newPassword.message}</p>
                )}
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted block mb-1.5">
                  Confirm new password <span className="text-danger">*</span>
                </label>
                <Controller
                  control={control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <Input
                      size="middle"
                      type={showNew ? "text" : "password"}
                      placeholder="Type it again to confirm"
                      status={errors.confirmPassword ? "error" : undefined}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />
                {errors.confirmPassword && (
                  <p className="text-[10px] text-danger mt-1">
                    {errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200/50 dark:border-amber-500/20">
                <AlertTriangle
                  size={13}
                  className="text-amber-600 dark:text-amber-400 mt-0.5 shrink-0"
                />
                <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                  After changing your password, you'll be signed out everywhere and need to sign in again with the new password.
                </p>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`inline-flex items-center gap-2 h-10 px-5 rounded-xl text-sm font-semibold transition-all ${
                    isSubmitting
                      ? "bg-border-light text-muted cursor-not-allowed"
                      : "bg-gradient-to-r from-primary to-accent text-white shadow-md hover:shadow-lg"
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Updating…
                    </>
                  ) : (
                    <>
                      <Save size={14} />
                      Update password
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      {/* Assigned sellers viewer */}
      <AssignedSellersModal
        open={showSellersModal}
        onClose={() => setShowSellersModal(false)}
        assignedSellerIds={user.assignedSellerIds}
      />

      {/* Post-change sign out prompt */}
      <Modal
        open={showSignOutModal}
        onCancel={() => setShowSignOutModal(false)}
        onOk={handleSignOutNow}
        okText="Sign out now"
        cancelText="Stay signed in"
        title={null}
      >
        <div className="py-2">
          <h3 className="text-base font-semibold text-foreground mb-2">
            Password updated successfully
          </h3>
          <p className="text-sm text-muted">
            You can keep working in this session, or sign out now and use your new password the next time you log in.
          </p>
        </div>
      </Modal>
    </motion.div>
  );
}
