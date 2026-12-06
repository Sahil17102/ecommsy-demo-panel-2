import { motion } from "framer-motion";
import { Check } from "lucide-react";
import {
  integrationPanels,
  integrationSection,
  type IntegrationPanel,
} from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { cn } from "@/landing/lib/utils";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

const accentText: Record<IntegrationPanel["accent"], string> = {
  brand: "text-brand-700 bg-brand-50",
  flame: "text-flame-700 bg-flame-50",
};

function Panel({ panel }: { panel: IntegrationPanel }) {
  const Icon = panel.icon;
  return (
    <motion.article
      variants={fadeUp}
      className="group relative flex flex-col overflow-hidden rounded-xl2 border border-line bg-white p-8 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-card sm:p-10"
    >
      {/* top accent line */}
      <span className="absolute inset-x-0 top-0 h-1 bg-brand-gradient opacity-80" />
      <div className="flex items-center gap-4">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-card bg-brand-gradient text-white shadow-glow">
          <Icon className="h-7 w-7" />
        </span>
        <span
          className={cn(
            "rounded-pill px-3 py-1 text-xs font-semibold uppercase tracking-wider",
            accentText[panel.accent],
          )}
        >
          {panel.badge}
        </span>
      </div>
      <h3 className="mt-6 font-display text-2xl font-bold text-ink">{panel.title}</h3>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-muted">{panel.description}</p>
      <ul className="mt-6 grid gap-2.5">
        {panel.points.map((point) => (
          <li key={point} className="flex items-start gap-3 text-sm text-ink/80">
            <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            {point}
          </li>
        ))}
      </ul>
    </motion.article>
  );
}

export function Integrations() {
  return (
    <Section>
      <Container>
        <SectionHeading
          eyebrow={integrationSection.eyebrow}
          title={integrationSection.title}
          subtitle={integrationSection.subtitle}
        />
        <motion.div
          variants={staggerContainer(0.14)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="mt-14 grid gap-6 lg:grid-cols-2"
        >
          {integrationPanels.map((panel) => (
            <Panel key={panel.title} panel={panel} />
          ))}
        </motion.div>
      </Container>
    </Section>
  );
}
