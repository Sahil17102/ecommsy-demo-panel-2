import { useState } from "react";
import { motion } from "framer-motion";
import { Check, Package, Search, Truck } from "lucide-react";
import { trackingSection } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { BrandLogo } from "@/landing/components/ui/BrandLogo";
import { cn } from "@/landing/lib/utils";
import { fadeUp, staggerContainer, viewportOnce, EASE_OUT } from "@/landing/lib/motion";

const { events } = trackingSection;
const doneCount = events.filter((e) => e.done).length;
const progress = Math.round((doneCount / events.length) * 100);

export function Tracking() {
  const [awb, setAwb] = useState(trackingSection.demoAwb);
  const [runId, setRunId] = useState(0);

  return (
    <Section id="tracking">
      <Container>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          {/* copy + input */}
          <div>
            <SectionHeading
              eyebrow={trackingSection.eyebrow}
              title={trackingSection.title}
              subtitle={trackingSection.subtitle}
              align="left"
              className="max-w-xl"
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setRunId((n) => n + 1);
              }}
              className="mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row"
            >
              <div className="flex flex-1 items-center gap-2 rounded-pill border border-line bg-white px-4 py-3 focus-within:border-brand-400">
                <Search className="h-4 w-4 shrink-0 text-muted" />
                <input
                  value={awb}
                  onChange={(e) => setAwb(e.target.value)}
                  placeholder="Enter AWB / tracking ID"
                  aria-label="Tracking ID"
                  className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
                />
              </div>
              <button
                type="submit"
                className="rounded-pill bg-brand-blue px-6 py-3 text-sm font-semibold text-white shadow-glow transition-transform duration-300 hover:-translate-y-0.5"
              >
                Track
              </button>
            </form>
          </div>

          {/* tracking result card */}
          <motion.div
            variants={fadeUp}
            initial="hidden"
            whileInView="show"
            viewport={viewportOnce}
            className="rounded-xl2 border border-line bg-white p-6 shadow-card sm:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
              <div className="flex items-center gap-3">
                <BrandLogo brand={trackingSection.courier} size={34} className="border border-line bg-white p-1" />
                <div>
                  <p className="text-xs text-muted">{trackingSection.courier.name}</p>
                  <p className="font-display text-sm font-bold text-ink">{awb || "—"}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-pill bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                <Truck className="h-3.5 w-3.5" />
                {progress}% complete
              </span>
            </div>

            {/* progress bar */}
            <div className="mt-5 h-1.5 w-full overflow-hidden rounded-pill bg-surface-2">
              <motion.div
                key={`bar-${runId}`}
                initial={{ width: 0 }}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 1, ease: EASE_OUT }}
                className="h-full rounded-pill bg-brand-gradient"
              />
            </div>

            {/* timeline */}
            <motion.ol
              key={`tl-${runId}`}
              variants={staggerContainer(0.12)}
              initial="hidden"
              animate="show"
              className="mt-6 space-y-1"
            >
              {events.map((event, i) => {
                const isLastDone = event.done && (i === doneCount - 1);
                return (
                  <motion.li key={event.status} variants={fadeUp} className="relative flex gap-4 pb-5 last:pb-0">
                    {/* connector */}
                    {i < events.length - 1 && (
                      <span
                        className={cn(
                          "absolute left-[15px] top-8 h-full w-0.5",
                          event.done ? "bg-brand-300" : "bg-line",
                        )}
                      />
                    )}
                    {/* node */}
                    <span
                      className={cn(
                        "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                        event.done ? "bg-brand-gradient text-white" : "border-2 border-line bg-white text-muted",
                      )}
                    >
                      {event.done ? (
                        <Check className="h-4 w-4" strokeWidth={3} />
                      ) : (
                        <Package className="h-4 w-4" />
                      )}
                      {isLastDone && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-brand-400 opacity-30" />
                      )}
                    </span>
                    <div className="flex flex-1 flex-wrap items-baseline justify-between gap-x-3 pt-1">
                      <p className={cn("text-sm font-semibold", event.done ? "text-ink" : "text-muted")}>
                        {event.status}
                        <span className="ml-2 font-normal text-muted">· {event.location}</span>
                      </p>
                      <span className="text-xs text-muted">{event.time}</span>
                    </div>
                  </motion.li>
                );
              })}
            </motion.ol>
          </motion.div>
        </div>
      </Container>
    </Section>
  );
}
