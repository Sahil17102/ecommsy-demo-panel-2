import { Check } from "lucide-react";
import {
  ASSIGNABLE_TEAM_ROLES,
  PERMISSIONS_BY_RESOURCE,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  type Permission,
  type TeamMemberRole,
} from "@/lib/permissions";

type AssignableRole = Exclude<TeamMemberRole, "owner">;

interface RolePermissionEditorProps {
  role: AssignableRole;
  /** null → use the role's default set; array → explicit override. */
  permissions: string[] | null;
  onRoleChange: (role: AssignableRole) => void;
  onPermissionsChange: (permissions: string[] | null) => void;
}

/**
 * Role picker + permission matrix used when creating/editing a team member.
 * When "Customize permissions" is off, the member inherits the role's default
 * set (permissions = null). Turning it on materialises the current effective
 * set into an editable override.
 */
export function RolePermissionEditor({
  role,
  permissions,
  onRoleChange,
  onPermissionsChange,
}: RolePermissionEditorProps) {
  const isCustom = permissions !== null;
  const effective = isCustom ? permissions : (ROLE_PERMISSIONS[role] as string[]);
  const effectiveSet = new Set(effective);

  const toggleCustom = (next: boolean) => {
    if (next) onPermissionsChange([...(ROLE_PERMISSIONS[role] as string[])]);
    else onPermissionsChange(null);
  };

  const togglePermission = (key: Permission) => {
    if (!isCustom) return;
    const set = new Set(permissions ?? []);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    onPermissionsChange([...set]);
  };

  return (
    <div className="space-y-4">
      {/* Role selector */}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-foreground">Role</span>
        <div className="flex flex-wrap gap-2">
          {ASSIGNABLE_TEAM_ROLES.map((r) => {
            const active = r === role;
            return (
              <button
                key={r}
                type="button"
                onClick={() => onRoleChange(r)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary/[0.08] text-primary"
                    : "border-border-light text-muted hover:border-primary/30 hover:text-foreground"
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">{ROLE_DESCRIPTIONS[role]}</p>
      </div>

      {/* Customize toggle */}
      <label className="flex items-center gap-2 text-xs font-medium text-foreground">
        <input
          type="checkbox"
          checked={isCustom}
          onChange={(e) => toggleCustom(e.target.checked)}
          className="h-4 w-4 rounded border-border-light text-primary focus:ring-primary"
        />
        Customize permissions
        {!isCustom && (
          <span className="font-normal text-muted">(using {ROLE_LABELS[role]} defaults)</span>
        )}
      </label>

      {/* Permission matrix */}
      <div
        className={`rounded-xl border border-border-light ${
          isCustom ? "" : "opacity-60"
        }`}
      >
        {PERMISSIONS_BY_RESOURCE.map((group, i) => (
          <div
            key={group.resource}
            className={i > 0 ? "border-t border-border-light" : ""}
          >
            <div className="px-4 py-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-tertiary">
                {group.resource}
              </p>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {group.permissions.map((perm) => {
                  const checked = effectiveSet.has(perm.key);
                  return (
                    <button
                      key={perm.key}
                      type="button"
                      disabled={!isCustom}
                      onClick={() => togglePermission(perm.key as Permission)}
                      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                        isCustom ? "hover:bg-background" : "cursor-default"
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          checked
                            ? "border-primary bg-primary text-white"
                            : "border-border-light"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className={checked ? "text-foreground" : "text-muted"}>
                        {perm.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
