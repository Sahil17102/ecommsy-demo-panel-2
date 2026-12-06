import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Box, Scale } from "lucide-react";
import { calculatorSection } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { fadeUp, viewportOnce } from "@/landing/lib/motion";

const { defaults, divisors, unit } = calculatorSection;

type Field = { key: "length" | "width" | "height"; label: string };
const dimensionFields: Field[] = [
  { key: "length", label: "Length" },
  { key: "width", label: "Width" },
  { key: "height", label: "Height" },
];

function NumberField({
  label,
  suffix,
  value,
  onChange,
}: {
  label: string;
  suffix: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
      <span className="flex items-center gap-2 rounded-card border border-line bg-white px-3.5 py-2.5 focus-within:border-brand-400">
        <input
          type="number"
          min={0}
          inputMode="decimal"
          value={Number.isNaN(value) ? "" : value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="w-full bg-transparent text-base font-semibold text-ink outline-none"
        />
        <span className="text-xs text-muted">{suffix}</span>
      </span>
    </label>
  );
}

export function WeightCalculator() {
  const [dims, setDims] = useState({
    length: defaults.length,
    width: defaults.width,
    height: defaults.height,
  });
  const [actualWeight, setActualWeight] = useState(defaults.actualWeight);
  const [divisor, setDivisor] = useState(defaults.divisor);

  const { volumetric, chargeable, volumetricIsHigher } = useMemo(() => {
    const l = dims.length || 0;
    const w = dims.width || 0;
    const h = dims.height || 0;
    const vol = (l * w * h) / divisor;
    const actual = actualWeight || 0;
    return {
      volumetric: vol,
      chargeable: Math.max(vol, actual),
      volumetricIsHigher: vol > actual,
    };
  }, [dims, actualWeight, divisor]);

  const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "0.00");

  return (
    <Section id="calculator" tone="muted">
      <Container>
        <div className="grid items-stretch gap-8 lg:grid-cols-2 lg:gap-12">
          {/* inputs */}
          <div>
            <SectionHeading
              eyebrow={calculatorSection.eyebrow}
              title={calculatorSection.title}
              subtitle={calculatorSection.subtitle}
              align="left"
              className="max-w-xl"
            />
            <div className="mt-8 rounded-xl2 border border-line bg-white p-6 shadow-soft sm:p-7">
              <div className="grid grid-cols-3 gap-3">
                {dimensionFields.map((field) => (
                  <NumberField
                    key={field.key}
                    label={field.label}
                    suffix={unit.dimension}
                    value={dims[field.key]}
                    onChange={(v) => setDims((d) => ({ ...d, [field.key]: v }))}
                  />
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <NumberField
                  label="Actual weight"
                  suffix={unit.weight}
                  value={actualWeight}
                  onChange={setActualWeight}
                />
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Shipping mode
                  </span>
                  <span className="flex items-center rounded-card border border-line bg-white px-2 py-2.5 focus-within:border-brand-400">
                    <select
                      value={divisor}
                      onChange={(e) => setDivisor(Number(e.target.value))}
                      className="w-full cursor-pointer bg-transparent text-sm font-semibold text-ink outline-none"
                    >
                      {divisors.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* result */}
          <motion.div
            variants={fadeUp}
            initial="hidden"
            whileInView="show"
            viewport={viewportOnce}
            className="flex flex-col justify-center gap-5 rounded-xl2 border border-line bg-white p-6 shadow-card sm:p-8"
          >
            <div className="grid grid-cols-2 gap-4">
              <Metric icon={Scale} label="Actual weight" value={`${fmt(actualWeight)} ${unit.weight}`} active={!volumetricIsHigher} />
              <Metric icon={Box} label="Volumetric weight" value={`${fmt(volumetric)} ${unit.weight}`} active={volumetricIsHigher} />
            </div>

            <div className="rounded-card border border-brand-100 bg-brand-50/60 p-5">
              <p className="text-xs uppercase tracking-widest text-muted">Chargeable weight</p>
              <p className="mt-1 font-display text-4xl font-extrabold text-gradient">
                {fmt(chargeable)} <span className="text-2xl">{unit.weight}</span>
              </p>
              <p className="mt-2 text-sm text-muted">
                Couriers bill the higher of the two — here it's the{" "}
                <span className="font-semibold text-ink">
                  {volumetricIsHigher ? "volumetric" : "actual"}
                </span>{" "}
                weight ({dims.length || 0}×{dims.width || 0}×{dims.height || 0} {unit.dimension} ÷ {divisor}).
              </p>
            </div>
          </motion.div>
        </div>
      </Container>
    </Section>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  active,
}: {
  icon: typeof Scale;
  label: string;
  value: string;
  active: boolean;
}) {
  return (
    <div
      className={
        active
          ? "rounded-card border border-flame-300 bg-flame-50 p-4"
          : "rounded-card border border-line bg-surface p-4"
      }
    >
      <span
        className={
          active
            ? "inline-flex h-9 w-9 items-center justify-center rounded-lg bg-flame-100 text-flame-600"
            : "inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600"
        }
      >
        <Icon className="h-4.5 w-4.5" />
      </span>
      <p className="mt-3 text-xs text-muted">{label}</p>
      <p className="font-display text-xl font-bold text-ink">{value}</p>
      {active && <p className="mt-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-flame-600">Chargeable</p>}
    </div>
  );
}
