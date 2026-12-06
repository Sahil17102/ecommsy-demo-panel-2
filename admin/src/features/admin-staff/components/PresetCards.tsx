import { useMemo } from "react";
import { Sparkles, CheckCircle2, Star, Pencil, Trash2 } from "lucide-react";
import type { RolePreset } from "../types";
import { useRolePresets } from "../queries";

/**
 * Horizontal preset card row, mirroring the Reports "Quick Presets" UX:
 * compact cards with name + description, active state shown via the
 * primary-accent ring + check glyph. Selecting a preset copies its
 * permission list into the parent form (via `onApply`).
 *
 * The matched preset is determined by exact permission set equality so the
 * "active" state reflects the form's current permission selection. If the
 * user fine-tunes after applying, the preset card de-activates — matching
 * the Reports tab behaviour.
 */
export interface PresetCardsProps {
  permissions: string[];
  onApply: (preset: RolePreset) => void;
  /** Optional handlers for managing custom presets inline. */
  onEditCustom?: (preset: RolePreset) => void;
  onDeleteCustom?: (preset: RolePreset) => void;
}

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = new Set(a);
  for (const k of b) if (!sa.has(k)) return false;
  return true;
}

export default function PresetCards({
  permissions,
  onApply,
  onEditCustom,
  onDeleteCustom,
}: PresetCardsProps) {
  const { data, isLoading } = useRolePresets();
  const presets = data?.items ?? [];

  const activeId = useMemo(() => {
    const match = presets.find((p) => setsEqual(p.permissions, permissions));
    return match?.id ?? null;
  }, [presets, permissions]);

  return (
    <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles size={15} className="text-primary" />
        <h2 className="text-sm font-semibold text-foreground">Pick a starting point</h2>
        <span className="text-[11px] text-muted">— you can fine-tune below</span>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-[88px] rounded-xl border border-border-light bg-background animate-pulse"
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
                    ? "border-primary/40 bg-primary/[0.06] shadow-sm"
                    : "border-border-light hover:border-primary/20 hover:bg-primary/[0.02]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onApply(preset)}
                  className="w-full text-left p-3"
                >
                  {isActive && (
                    <div className="absolute top-2 right-2">
                      <CheckCircle2 size={14} className="text-primary" />
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 mb-0.5">
                    {preset.isBuiltIn && <Star size={10} className="text-amber-500 fill-amber-400" />}
                    <p
                      className={`text-xs font-semibold ${
                        isActive ? "text-primary" : "text-foreground"
                      }`}
                    >
                      {preset.name}
                    </p>
                  </div>
                  <p className="text-[10px] text-muted leading-snug line-clamp-2 min-h-[28px]">
                    {preset.description ?? `${preset.permissions.length} permission${preset.permissions.length === 1 ? "" : "s"}`}
                  </p>
                </button>
                {!preset.isBuiltIn && (onEditCustom || onDeleteCustom) && (
                  <div className="absolute bottom-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    {onEditCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditCustom(preset);
                        }}
                        className="w-6 h-6 rounded-md hover:bg-background flex items-center justify-center text-muted hover:text-foreground"
                        title="Edit preset"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                    {onDeleteCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustom(preset);
                        }}
                        className="w-6 h-6 rounded-md hover:bg-danger/10 flex items-center justify-center text-muted hover:text-danger"
                        title="Delete preset"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
