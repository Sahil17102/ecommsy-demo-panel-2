import { motion } from "framer-motion";
import { Check, Sparkles } from "lucide-react";
import { plans, pricingSection, type Plan } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { Button } from "@/landing/components/ui/Button";
import { cn } from "@/landing/lib/utils";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

function PlanCard({ plan }: { plan: Plan }) {
  return (
    <motion.article
      variants={fadeUp}
      className={cn(
        "relative flex flex-col rounded-xl2 border p-8 sm:p-9",
        plan.highlight
          ? "border-transparent bg-brand-gradient text-white shadow-float"
          : "border-line bg-white text-ink shadow-soft",
      )}
    >
      {plan.highlight && (
        <span className="absolute -top-3.5 left-8 inline-flex items-center gap-1.5 rounded-pill bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-card">
          <Sparkles className="h-3.5 w-3.5" /> Most popular
        </span>
      )}
      <h3 className="font-display text-xl font-bold">{plan.name}</h3>
      <p className={cn("mt-1 text-sm", plan.highlight ? "text-brand-100/70" : "text-muted")}>
        {plan.audience}
      </p>
      <div className="mt-6 flex items-end gap-2">
        <span className="font-display text-4xl font-extrabold tracking-tight">
          {plan.price}
        </span>
        <span
          className={cn(
            "pb-1.5 text-sm",
            plan.highlight ? "text-brand-100/70" : "text-muted",
          )}
        >
          {plan.priceNote}
        </span>
      </div>
      <div
        className={cn(
          "my-7 h-px w-full",
          plan.highlight ? "bg-white/10" : "bg-line",
        )}
      />
      <ul className="flex flex-1 flex-col gap-3">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-3 text-sm">
            <span
              className={cn(
                "mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                plan.highlight ? "bg-white/10 text-flame-300" : "bg-brand-50 text-brand-600",
              )}
            >
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            <span className={plan.highlight ? "text-white/85" : "text-ink/80"}>
              {feature}
            </span>
          </li>
        ))}
      </ul>
      <Button
        href={plan.cta.href}
        variant={plan.highlight ? "light" : "outline"}
        size="lg"
        className="mt-8 w-full"
      >
        {plan.cta.label}
      </Button>
    </motion.article>
  );
}

export function Pricing() {
  return (
    <Section id="pricing" tone="muted">
      <Container>
        <SectionHeading
          eyebrow={pricingSection.eyebrow}
          title={pricingSection.title}
          subtitle={pricingSection.subtitle}
        />
        <motion.div
          variants={staggerContainer(0.14)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="mx-auto mt-14 grid max-w-4xl gap-6 md:grid-cols-2"
        >
          {plans.map((plan) => (
            <PlanCard key={plan.name} plan={plan} />
          ))}
        </motion.div>
      </Container>
    </Section>
  );
}
