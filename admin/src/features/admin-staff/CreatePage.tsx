import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input, Select, Modal, Popover, Tag } from "antd";
import { toast } from "sonner";
import {
  ArrowLeft,
  UserCog,
  IdCard,
  Building2,
  KeyRound,
  Sparkles,
  Loader2,
  Copy,
  RefreshCw,
  CheckCircle2,
  Save,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Star,
  Info,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import {
  createStaffSchema,
  getCreateStaffDefaults,
  generateTempPassword,
  DESIGNATION_OPTIONS,
  type CreateStaffFormValues,
} from "./schemas";
import { useCreateStaff, useRolePresets } from "./queries";
import SellerPicker from "./components/SellerPicker";
import PermissionPicker from "./components/PermissionPicker";
import { getPermissionDef, PERMISSION_GROUP_ORDER } from "./permissions";
import type { RolePreset } from "./types";

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  for (const k of b) if (!s.has(k)) return false;
  return true;
}

/** Popover content showing a preset's permissions grouped by resource. */
function PresetPermissionList({ permissions }: { permissions: string[] }) {
  const grouped: Record<string, string[]> = {};
  for (const key of permissions) {
    const def = getPermissionDef(key);
    if (!def) continue;
    if (!grouped[def.group]) grouped[def.group] = [];
    grouped[def.group].push(def.label);
  }
  if (permissions.length === 0) {
    return (
      <div className="text-xs text-muted py-2 max-w-[260px]">
        Read-only access. They can browse data for assigned sellers but can't change anything.
      </div>
    );
  }
  return (
    <div className="space-y-2 max-w-[280px] max-h-72 overflow-y-auto pr-1">
      {PERMISSION_GROUP_ORDER.map((g) => {
        const items = grouped[g];
        if (!items || items.length === 0) return null;
        return (
          <div key={g}>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted mb-1">
              {g}
            </p>
            <ul className="space-y-0.5">
              {items.map((label) => (
                <li
                  key={label}
                  className="flex items-start gap-1.5 text-[11px] text-foreground"
                >
                  <CheckCircle2 size={11} className="text-primary mt-[2px] shrink-0" />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Top-of-page preset picker — Reports-style horizontal cards with hoverable info. */
function RolePresetSection({
  selectedPermissions,
  onApply,
}: {
  selectedPermissions: string[];
  onApply: (preset: RolePreset) => void;
}) {
  const { data, isLoading } = useRolePresets();
  const presets = data?.items ?? [];
  const activeId = presets.find((p) => setsEqual(p.permissions, selectedPermissions))?.id ?? null;
  const isCustom = selectedPermissions.length > 0 && !activeId;

  return (
    <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Sparkles size={15} className="text-primary" />
        <h2 className="text-sm font-semibold text-foreground">Pick a role</h2>
        <span className="text-[11px] text-muted">— this fills in their permissions automatically</span>
      </div>
      <p className="text-[11px] text-muted mb-4">
        Hover the <Info size={10} className="inline align-baseline" /> on any role to see exactly what they'll be able to do. You can fine-tune below if needed.
      </p>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-[96px] rounded-xl border border-border-light bg-background animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {presets.map((preset) => {
            const isActive = preset.id === activeId;
            return (
              <div
                key={preset.id}
                className={`group relative rounded-xl border transition-all duration-200 ${
                  isActive
                    ? "border-primary/50 bg-primary/[0.07] shadow-sm"
                    : "border-border-light hover:border-primary/20 hover:bg-primary/[0.02]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onApply(preset)}
                  className="w-full text-left p-3 pr-8"
                >
                  {isActive && (
                    <div className="absolute top-2 right-2">
                      <CheckCircle2 size={14} className="text-primary" />
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 mb-1">
                    {preset.isBuiltIn && (
                      <Star size={10} className="text-amber-500 fill-amber-400" />
                    )}
                    <p
                      className={`text-xs font-semibold ${
                        isActive ? "text-primary" : "text-foreground"
                      }`}
                    >
                      {preset.name}
                    </p>
                  </div>
                  <p className="text-[10px] text-muted leading-snug line-clamp-2 min-h-[28px]">
                    {preset.description ?? `${preset.permissions.length} permissions`}
                  </p>
                  <div className="text-[10px] font-medium text-primary mt-1.5">
                    {preset.permissions.length === 0
                      ? "View-only"
                      : `${preset.permissions.length} permission${preset.permissions.length === 1 ? "" : "s"}`}
                  </div>
                </button>
                <Popover
                  trigger="hover"
                  placement="bottom"
                  content={<PresetPermissionList permissions={preset.permissions} />}
                  title={
                    <span className="text-xs font-semibold">
                      What &ldquo;{preset.name}&rdquo; can do
                    </span>
                  }
                >
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-2 right-2 w-6 h-6 rounded-md hover:bg-background flex items-center justify-center text-muted hover:text-foreground transition-colors"
                    aria-label={`Show permissions for ${preset.name}`}
                  >
                    <Info size={11} />
                  </button>
                </Popover>
              </div>
            );
          })}
        </div>
      )}

      {isCustom && (
        <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[11px] font-medium">
          <Info size={11} />
          Custom permissions selected — doesn't match any role above
        </div>
      )}
    </section>
  );
}

export default function CreateTeamMemberPage() {
  const navigate = useNavigate();
  const createMutation = useCreateStaff();

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
    watch,
    trigger,
  } = useForm<CreateStaffFormValues>({
    resolver: zodResolver(createStaffSchema),
    defaultValues: getCreateStaffDefaults(),
    mode: "onChange",
  });

  const password = watch("password");
  const sellers = watch("assignedSellerIds");
  const permissions = watch("permissions");
  const roleLabel = watch("roleLabel");

  const [showPassword, setShowPassword] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [createdSummary, setCreatedSummary] = useState<{
    name: string;
    email: string;
    tempPassword: string;
  } | null>(null);

  const handleApplyPreset = (preset: RolePreset) => {
    setValue("permissions", preset.permissions, { shouldDirty: true, shouldValidate: true });
    setValue("roleLabel", preset.name, { shouldDirty: true });
  };

  const handleGeneratePassword = async () => {
    const generated = generateTempPassword();
    setValue("password", generated, {
      shouldValidate: true,
      shouldDirty: true,
      shouldTouch: true,
    });
    setShowPassword(true);
    await trigger("password");
    toast.success("Strong password generated", { duration: 1500 });
  };

  const onSubmit = async (values: CreateStaffFormValues) => {
    try {
      const cleaned = {
        name: values.name,
        email: values.email,
        password: values.password,
        phone: values.phone || undefined,
        designation: values.designation || undefined,
        roleLabel: values.roleLabel || undefined,
        assignedSellerIds: values.assignedSellerIds,
        permissions: values.permissions,
      };
      await createMutation.mutateAsync(cleaned);
      setCreatedSummary({
        name: values.name,
        email: values.email,
        tempPassword: values.password,
      });
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        "Failed to create team member";
      toast.error(msg);
    }
  };

  const sellerCount = sellers?.length ?? 0;
  const permissionCount = permissions?.length ?? 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-5"
    >
      <Link
        to="/team-members"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft size={13} />
        Back to team members
      </Link>

      <PageHeader
        icon={UserCog}
        title="Add a team member"
        subtitle="Create a staff account, choose a role, and pick which sellers they should manage."
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {/* ── 1. Role preset (top, prominent — Reports-style) ── */}
        <RolePresetSection
          selectedPermissions={permissions ?? []}
          onApply={handleApplyPreset}
        />

        {/* ── 2. Two-column layout ── */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <div className="xl:col-span-2 space-y-5">
            {/* Personal info */}
            <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
              <div className="flex items-center gap-2 mb-4">
                <IdCard size={15} className="text-primary" />
                <h2 className="text-sm font-semibold text-foreground">Personal info</h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-muted block mb-1.5">
                    Full name <span className="text-danger">*</span>
                  </label>
                  <Controller
                    control={control}
                    name="name"
                    render={({ field }) => (
                      <Input
                        size="middle"
                        placeholder="e.g. Sarah Mehta"
                        status={errors.name ? "error" : undefined}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                  {errors.name && (
                    <p className="text-[10px] text-danger mt-1">{errors.name.message}</p>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-medium text-muted block mb-1.5">
                    Email <span className="text-danger">*</span>
                  </label>
                  <Controller
                    control={control}
                    name="email"
                    render={({ field }) => (
                      <Input
                        size="middle"
                        type="email"
                        placeholder="sarah@yourcompany.com"
                        status={errors.email ? "error" : undefined}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                  <p className="text-[10px] text-muted mt-1">They'll log in with this.</p>
                  {errors.email && (
                    <p className="text-[10px] text-danger mt-1">{errors.email.message}</p>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-medium text-muted block mb-1.5">
                    Mobile number
                  </label>
                  <Controller
                    control={control}
                    name="phone"
                    render={({ field }) => (
                      <Input
                        size="middle"
                        placeholder="10-digit number"
                        status={errors.phone ? "error" : undefined}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                  <p className="text-[10px] text-muted mt-1">For account recovery and notifications.</p>
                  {errors.phone && (
                    <p className="text-[10px] text-danger mt-1">{errors.phone.message}</p>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-medium text-muted block mb-1.5">
                    Designation
                  </label>
                  <Controller
                    control={control}
                    name="designation"
                    render={({ field }) => (
                      <Select
                        size="middle"
                        mode="tags"
                        maxCount={1}
                        placeholder="Pick or type a custom title"
                        value={field.value ? [field.value] : []}
                        onChange={(vals: string[]) => field.onChange(vals[0] ?? "")}
                        style={{ width: "100%" }}
                        options={DESIGNATION_OPTIONS.map((d) => ({ value: d, label: d }))}
                      />
                    )}
                  />
                  <p className="text-[10px] text-muted mt-1">
                    Pick a preset or type a custom title.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-muted block mb-1.5">
                    Temporary password <span className="text-danger">*</span>
                  </label>
                  <div className="flex gap-1.5">
                    <Controller
                      control={control}
                      name="password"
                      render={({ field }) => (
                        <Input
                          size="middle"
                          type={showPassword ? "text" : "password"}
                          placeholder="At least 8 characters"
                          status={errors.password ? "error" : undefined}
                          suffix={
                            <button
                              type="button"
                              onClick={() => setShowPassword((v) => !v)}
                              className="text-muted hover:text-foreground transition-colors"
                              aria-label={showPassword ? "Hide password" : "Show password"}
                            >
                              {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          }
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                        />
                      )}
                    />
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-background border border-border-light text-xs font-medium text-foreground hover:bg-background-elevated transition-colors"
                      title="Generate strong password"
                    >
                      <RefreshCw size={11} />
                      Generate
                    </button>
                  </div>
                  <p className="text-[10px] text-muted mt-1">
                    We'll email this to them. They can change it after signing in.
                  </p>
                  {errors.password && (
                    <p className="text-[10px] text-danger mt-1">{errors.password.message}</p>
                  )}
                </div>
              </div>
            </section>

            {/* Assigned sellers */}
            <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
              <div className="flex items-center gap-2 mb-1">
                <Building2 size={15} className="text-primary" />
                <h2 className="text-sm font-semibold text-foreground">Assigned sellers</h2>
              </div>
              <p className="text-[11px] text-muted mb-4">
                Pick the sellers this person should be able to see and work on. They won't see anything else.
              </p>
              <Controller
                control={control}
                name="assignedSellerIds"
                render={({ field }) => (
                  <SellerPicker value={field.value} onChange={field.onChange} />
                )}
              />
            </section>

            {/* Advanced — fine-tune permissions (collapsible) */}
            <section className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between p-4 sm:p-5 hover:bg-background-elevated/60 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <KeyRound size={15} className="text-primary" />
                  <h2 className="text-sm font-semibold text-foreground">
                    Customize permissions
                  </h2>
                  <span className="text-[11px] text-muted">— optional, fine-tune what's allowed</span>
                </div>
                {showAdvanced ? (
                  <ChevronUp size={14} className="text-muted" />
                ) : (
                  <ChevronDown size={14} className="text-muted" />
                )}
              </button>
              <AnimatePresence initial={false}>
                {showAdvanced && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="p-4 sm:p-5 pt-0">
                      <p className="text-[11px] text-muted mb-3 pt-2 border-t border-border-light">
                        Most teams just pick a role above. Use this if you need a custom mix —
                        the role label will switch to <Tag color="orange" className="!text-[10px] !leading-none !py-0">Custom</Tag>.
                      </p>
                      <Controller
                        control={control}
                        name="permissions"
                        render={({ field }) => (
                          <PermissionPicker value={field.value} onChange={field.onChange} />
                        )}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          </div>

          {/* ── Right: sticky summary ── */}
          <div className="space-y-3">
            <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5 sticky top-4">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles size={15} className="text-primary" />
                <h2 className="text-sm font-semibold text-foreground">Summary</h2>
              </div>

              <div className="bg-background rounded-xl border border-border-light p-3 mb-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted">Role</span>
                  <span className="text-xs font-semibold text-foreground truncate max-w-[60%] text-right">
                    {roleLabel || "Not picked"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted">Sellers</span>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      sellerCount > 0 ? "text-primary" : "text-muted"
                    }`}
                  >
                    {sellerCount} selected
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted">Permissions</span>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      permissionCount > 0 ? "text-primary" : "text-muted"
                    }`}
                  >
                    {permissionCount} granted
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted">Password</span>
                  <span className={`text-xs font-semibold ${password ? "text-success" : "text-muted"}`}>
                    {password ? "✓ Set" : "Required"}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold transition-all duration-200 ${
                  isSubmitting
                    ? "bg-border-light text-muted cursor-not-allowed"
                    : "bg-brand-gradient text-white shadow-md hover:shadow-lg hover:scale-[1.01] active:scale-[0.99]"
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Creating…
                  </>
                ) : (
                  <>
                    <Save size={16} />
                    Create team member
                  </>
                )}
              </button>

              <p className="text-[10px] text-muted text-center mt-2">
                They'll receive a welcome email with their temporary password.
              </p>
            </section>
          </div>
        </div>
      </form>

      {/* Success modal */}
      <Modal
        open={!!createdSummary}
        onCancel={() => navigate("/team-members")}
        onOk={() => navigate("/team-members")}
        okText="Done"
        cancelButtonProps={{ style: { display: "none" } }}
        closable={false}
        maskClosable={false}
        title={null}
      >
        {createdSummary && (
          <div className="py-2">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 size={20} className="text-success" />
              <h3 className="text-base font-semibold text-foreground">
                Team member created
              </h3>
            </div>
            <p className="text-sm text-muted mb-4">
              <strong className="text-foreground">{createdSummary.name}</strong> can sign in
              at <code className="text-xs">{createdSummary.email}</code>. We've sent them a
              welcome email with the temporary password below — share it directly if you'd
              prefer.
            </p>
            <div className="flex items-center gap-2 p-3 rounded-lg bg-background border border-border-light">
              <code className="flex-1 text-sm font-mono text-foreground break-all">
                {createdSummary.tempPassword}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(createdSummary.tempPassword);
                  toast.success("Password copied");
                }}
                className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-md bg-primary text-white text-xs font-medium hover:bg-primary/90"
              >
                <Copy size={12} />
                Copy
              </button>
            </div>
          </div>
        )}
      </Modal>
    </motion.div>
  );
}
