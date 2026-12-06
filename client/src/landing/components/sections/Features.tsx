import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { featureBlocks, featureSection, type FeatureBlock } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

function FeatureCard({ block }: { block: FeatureBlock }) {
  const Icon = block.icon;
  return (
    <motion.article
      variants={fadeUp}
      className="group relative overflow-hidden rounded-xl2 border border-line bg-white p-7 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:border-brand-200 hover:shadow-card sm:p-8"
    >
      <div className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-brand-gradient opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-20" />
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-card bg-brand-gradient text-white shadow-glow">
        <Icon className="h-6 w-6" />
      </span>
      <h3 className="mt-5 font-display text-xl font-bold text-ink">{block.title}</h3>
      <p className="mt-2.5 text-[0.95rem] leading-relaxed text-muted">
        {block.description}
      </p>
      <ul className="mt-5 space-y-2.5">
        {block.points.map((point) => (
          <li key={point} className="flex items-start gap-2.5 text-sm text-ink/80">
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

export function Features() {
  return (
    <Section id="why" tone="muted">
      <Container className="relative">
        <SectionHeading
          eyebrow={featureSection.eyebrow}
          title={featureSection.title}
          subtitle={featureSection.subtitle}
        />
        <motion.div
          variants={staggerContainer(0.12)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="mt-14 grid gap-6 md:grid-cols-2"
        >
          {featureBlocks.map((block) => (
            <FeatureCard key={block.title} block={block} />
          ))}
        </motion.div>
      </Container>
    </Section>
  );
}
