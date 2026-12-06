import { useState } from "react";
import { Loader2 } from "lucide-react";

function ActionButton({
  label,
  icon,
  onClick,
  variant = "primary",
  size = "sm",
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => Promise<void>;
  variant?: "primary" | "outline" | "danger" | "success";
  size?: "sm" | "xs";
}) {
  const [loading, setLoading] = useState(false);

  async function handle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (loading) return;
    setLoading(true);
    try {
      await onClick();
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  }

  const styles = {
    primary:
      "bg-primary text-white shadow-sm shadow-primary/20 hover:bg-primary/90 hover:shadow-md hover:shadow-primary/25 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:ring-offset-1",
    outline:
      "bg-background border border-border-light text-muted hover:text-primary hover:border-primary/30 hover:bg-primary/[0.04] focus:outline-none focus:ring-2 focus:ring-primary/15",
    danger:
      "bg-background border border-red-200/70 text-red-500 hover:bg-red-50 hover:border-red-300/70 focus:outline-none focus:ring-2 focus:ring-red-200/40",
    success:
      "bg-emerald-50 border border-emerald-200/60 text-emerald-600 hover:bg-emerald-100/60 focus:outline-none focus:ring-2 focus:ring-emerald-200/40",
  };

  const sizeStyles = {
    sm: "px-3 py-1.5 text-[11px] gap-1.5 rounded-lg",
    xs: "px-2 py-1 text-[10px] gap-1 rounded-md",
  };

  return (
    <button
      onClick={handle}
      disabled={loading}
      className={`inline-flex items-center font-semibold transition-all disabled:opacity-50 shrink-0 ${styles[variant]} ${sizeStyles[size]}`}
    >
      {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : icon}
      {label}
    </button>
  );
}

export default ActionButton;
