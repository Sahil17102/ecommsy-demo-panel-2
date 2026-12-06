import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { ctaBanner } from "@/landing/config/content";
import { Container } from "@/landing/components/ui/Container";
import { Button } from "@/landing/components/ui/Button";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

export function CtaBanner() {
  return (
    <section className="relative py-20 sm:py-24">
      <Container>
        <motion.div
          variants={staggerContainer(0.12)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="relative overflow-hidden rounded-xl2 bg-brand-gradient px-6 py-16 text-center sm:px-12 sm:py-20"
        >
          {/* crisp decorative dot grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(70%_90%_at_50%_50%,black,transparent)]"
          />
          {/* sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-10 -top-24 h-48 bg-white/20 blur-2xl"
            style={{ clipPath: "polygon(0 0, 100% 0, 80% 100%, 20% 100%)" }}
          />

          <motion.h2
            variants={fadeUp}
            className="relative font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl md:text-5xl"
          >
            {ctaBanner.title}
          </motion.h2>
          <motion.p
            variants={fadeUp}
            className="relative mx-auto mt-4 max-w-lg text-base text-white/85 sm:text-lg"
          >
            {ctaBanner.subtitle}
          </motion.p>
          <motion.div variants={fadeUp} className="relative mt-9 flex justify-center">
            <Button variant="light" size="lg" href={ctaBanner.button.href}>
              {ctaBanner.button.label}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </motion.div>
        </motion.div>
      </Container>
    </section>
  );
}
