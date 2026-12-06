import { motion } from "framer-motion";
import { stats, type Stat } from "@/landing/config/content";
import { Container } from "@/landing/components/ui/Container";
import { useCountUp } from "@/landing/hooks/useCountUp";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";

function StatCard({ stat }: { stat: Stat }) {
  const { ref, display } = useCountUp(stat.value, stat.decimals ?? 0);
  return (
    <motion.div
      variants={fadeUp}
      className="flex flex-col items-center gap-1 px-4 text-center"
    >
      <span
        ref={ref}
        className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl"
      >
        {stat.prefix}
        {display}
        {stat.suffix}
      </span>
      <span className="text-sm font-medium text-muted">{stat.label}</span>
    </motion.div>
  );
}

export function Stats() {
  return (
    <section className="relative z-10 -mt-14">
      <Container>
        <motion.div
          variants={staggerContainer(0.1)}
          initial="hidden"
          whileInView="show"
          viewport={viewportOnce}
          className="grid grid-cols-2 gap-y-8 rounded-xl2 border border-line bg-white p-8 shadow-card sm:p-10 lg:grid-cols-4 lg:divide-x lg:divide-line"
        >
          {stats.map((stat) => (
            <StatCard key={stat.label} stat={stat} />
          ))}
        </motion.div>
      </Container>
    </section>
  );
}
