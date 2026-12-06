import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { capabilities, capabilitySection, type Capability } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

function CapabilityCard({ item }: { item: Capability }) {
  const Icon = item.icon;
  return (
    <motion.article
      variants={fadeUp}
      className="group relative flex flex-col gap-4 overflow-hidden rounded-xl2 border border-line bg-surface p-7 transition-all duration-300 hover:-translate-y-1 hover:border-brand-200 hover:bg-white hover:shadow-card"
    >
      <div className="flex items-center justify-between">
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-card border border-brand-100 bg-white text-brand-600 transition-colors duration-300 group-hover:bg-brand-gradient group-hover:text-white">
          <Icon className="h-6 w-6" />
        </span>
        <ArrowUpRight className="h-5 w-5 text-muted/40 transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand-500" />
      </div>
      <h3 className="font-display text-lg font-bold text-ink">{item.title}</h3>
      <p className="text-[0.95rem] leading-relaxed text-muted">{item.description}</p>
    </motion.article>
  );
}

export function Capabilities() {
  return (
    <Section id="services">
      <Container>
        <SectionHeading
          eyebrow={capabilitySection.eyebrow}
          title={capabilitySection.title}
          subtitle={capabilitySection.subtitle}
        />
        <motion.div
          variants={staggerContainer(0.08)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
        >
          {capabilities.map((item) => (
            <CapabilityCard key={item.title} item={item} />
          ))}
        </motion.div>
      </Container>
    </Section>
  );
}
