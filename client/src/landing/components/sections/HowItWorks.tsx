import { motion } from "framer-motion";
import { howItWorksSection, steps, type Step } from "@/landing/config/content";
import { storePlatforms } from "@/landing/config/brands";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { BrandLogo } from "@/landing/components/ui/BrandLogo";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

function StepItem({ step, index }: { step: Step; index: number }) {
  const Icon = step.icon;
  return (
    <motion.div variants={fadeUp} className="relative flex flex-col items-center text-center">
      {/* node */}
      <div className="relative z-10">
        {/* soft lilac halo */}
        <span className="absolute -inset-3 -z-10 rounded-full bg-lilac-300/30 blur-[1px]" />
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-blue text-white shadow-glow ring-8 ring-surface">
          <Icon className="h-7 w-7" />
        </span>
        <span className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-flame-500 font-display text-xs font-bold text-white shadow-sm ring-4 ring-surface">
          {index + 1}
        </span>
      </div>

      <h3 className="mt-6 font-display text-xl font-bold text-ink">{step.title}</h3>
      <p className="mt-2 max-w-xs text-[0.95rem] leading-relaxed text-muted">{step.description}</p>

      {index === 0 ? (
        <div className="mt-5 flex items-center gap-2">
          {storePlatforms.map((brand) => (
            <span
              key={brand.name}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white shadow-soft"
            >
              <BrandLogo brand={brand} size={20} />
            </span>
          ))}
          <span className="text-xs font-medium text-muted">+ more</span>
        </div>
      ) : (
        <span className="mt-5 inline-flex items-center gap-1.5 rounded-pill border border-line bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-soft">
          {step.tag}
        </span>
      )}
    </motion.div>
  );
}

export function HowItWorks() {
  return (
    <Section id="how" tone="muted">
      <Container className="relative">
        <SectionHeading
          eyebrow={howItWorksSection.eyebrow}
          title={howItWorksSection.title}
          subtitle={howItWorksSection.subtitle}
        />

        <motion.div
          variants={staggerContainer(0.18)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="relative mt-16 grid gap-y-14 md:grid-cols-3"
        >
          {/* connecting route rail with a shuttling courier dot (desktop) */}
          <div className="pointer-events-none absolute inset-x-[16.66%] top-8 hidden md:block">
            <div className="h-[3px] w-full rounded-full bg-brand-gradient opacity-25" />
            <div
              aria-hidden="true"
              className="absolute inset-0 h-[3px] w-full rounded-full opacity-60 [background-image:repeating-linear-gradient(90deg,var(--color-brand-400)_0_5px,transparent_5px_13px)]"
            />
            <motion.span
              className="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-brand-blue shadow-glow ring-4 ring-surface"
              animate={{ left: ["0%", "100%"] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut", repeatType: "reverse" }}
            />
          </div>

          {steps.map((step, i) => (
            <StepItem key={step.title} step={step} index={i} />
          ))}
        </motion.div>
      </Container>
    </Section>
  );
}
