/**
 * The non-select filter controls on the orders list — a date window, a weight
 * window and a plain text box. They share FilterSelect's 34px chrome so a row
 * of mixed filters lines up.
 */

const BASE =
  "w-full h-[34px] px-2.5 rounded-lg border bg-background text-xs text-foreground " +
  "placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40";

function borderFor(active: boolean): string {
  return active ? "border-primary/40 bg-primary/[0.03]" : "border-border-light";
}

/** Inclusive from/to day window. Empty on either side means "open-ended". */
export function DateRangeFilter({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="date"
        value={from}
        // A window can't start after it ends; the pickers bound each other so a
        // seller can't build a range that returns nothing.
        max={to || undefined}
        onChange={(e) => onChange({ from: e.target.value, to })}
        className={`${BASE} ${borderFor(!!from)}`}
        aria-label="Orders from date"
      />
      <span className="text-[10px] text-tertiary shrink-0">to</span>
      <input
        type="date"
        value={to}
        min={from || undefined}
        onChange={(e) => onChange({ from, to: e.target.value })}
        className={`${BASE} ${borderFor(!!to)}`}
        aria-label="Orders to date"
      />
    </div>
  );
}

/**
 * Weight window, entered in KILOGRAMS because that is how sellers think about a
 * parcel, and converted to the grams the API stores at the edge.
 */
export function WeightRangeFilter({
  minKg,
  maxKg,
  onChange,
}: {
  minKg: string;
  maxKg: string;
  onChange: (next: { minKg: string; maxKg: string }) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={0.1}
        placeholder="Min kg"
        value={minKg}
        onChange={(e) => onChange({ minKg: e.target.value, maxKg })}
        className={`${BASE} ${borderFor(!!minKg)}`}
        aria-label="Minimum weight in kg"
      />
      <span className="text-[10px] text-tertiary shrink-0">to</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={0.1}
        placeholder="Max kg"
        value={maxKg}
        onChange={(e) => onChange({ minKg, maxKg: e.target.value })}
        className={`${BASE} ${borderFor(!!maxKg)}`}
        aria-label="Maximum weight in kg"
      />
    </div>
  );
}

/** Free-text filter (used for the item/SKU search). */
export function TextFilter({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`${BASE} ${borderFor(!!value)}`}
    />
  );
}
