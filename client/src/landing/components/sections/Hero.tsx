import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Zap } from "lucide-react";
import { hero } from "@/landing/config/content";
import { site } from "@/landing/config/site";
import { Container } from "@/landing/components/ui/Container";
import { Button } from "@/landing/components/ui/Button";
import { Eyebrow } from "@/landing/components/ui/Eyebrow";
import { fadeUp, staggerContainer } from "@/landing/lib/motion";

export function Hero() {
  return (
    <section id="home" className="relative isolate overflow-hidden pb-24 pt-32 sm:pb-28 sm:pt-36">
      <HeroBackdrop />
      <Container className="relative z-10 grid items-center gap-16 lg:grid-cols-[1.05fr_0.95fr]">
        {/* copy */}
        <motion.div
          variants={staggerContainer(0.12)}
          initial="hidden"
          animate="show"
          className="flex flex-col items-start gap-6"
        >
          <motion.div variants={fadeUp}>
            <Eyebrow>{hero.eyebrow}</Eyebrow>
          </motion.div>
          <motion.h1
            variants={fadeUp}
            className="font-display text-4xl font-extrabold leading-[1.04] tracking-tight text-ink sm:text-5xl lg:text-[3.6rem]"
          >
            {hero.titleLead}{" "}
            <span className="relative inline-block text-gradient">
              {hero.titleAccent}
              <svg
                className="absolute -bottom-2 left-0 h-3 w-full text-flame-400"
                viewBox="0 0 300 12"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M2 9C60 3 150 3 298 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            </span>
          </motion.h1>
          <motion.p
            variants={fadeUp}
            className="max-w-xl text-base leading-relaxed text-muted sm:text-lg"
          >
            {hero.subtitle}
          </motion.p>
          <motion.div variants={fadeUp} className="flex flex-wrap items-center gap-3">
            <Button size="lg" href={site.cta.primary.href}>
              {site.cta.primary.label}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="lg" href={site.cta.join.href}>
              {site.cta.join.label}
            </Button>
          </motion.div>
          <motion.p variants={fadeUp} className="text-sm font-medium text-muted">
            {hero.trustNote}
          </motion.p>
        </motion.div>

        {/* visual */}
        <HeroVisual />
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Backdrop — clean, professional ambient wash with a soft lilac presence.   */
/* -------------------------------------------------------------------------- */
function HeroBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      {/* base gradient — light, with a gentle lilac → blue tint */}
      <div className="absolute inset-0 bg-gradient-to-br from-lilac-200 via-canvas to-brand-50" />

      {/* soft corner glows — lilac-forward, subtle, never busy (token-driven) */}
      <div
        className="absolute inset-0 opacity-80"
        style={{
          backgroundImage:
            "radial-gradient(58% 64% at 88% 10%, var(--color-lilac-300), transparent 70%)," +
            "radial-gradient(46% 52% at 18% 18%, var(--color-lilac-200), transparent 72%)," +
            "radial-gradient(50% 55% at 6% 88%, var(--color-brand-100), transparent 72%)",
        }}
      />

      {/* faint dot grid, masked so it fades toward the edges */}
      <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(var(--color-lilac-300)_1px,transparent_1px)] [background-size:30px_30px] [mask-image:radial-gradient(80%_75%_at_50%_30%,black,transparent)]" />

      {/* bottom fade into the next section */}
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-canvas to-transparent" />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Animated live-route tracking card                                         */
/* -------------------------------------------------------------------------- */
const ROUTE = "M30 188 C 110 214, 132 110, 222 132 C 304 152, 326 64, 398 58";
const TRIP_DURATION = "6s";

function HeroVisual() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 40, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
      className="relative mx-auto w-full max-w-md"
    >
      <div className="overflow-hidden rounded-xl2 border border-line bg-white shadow-float">
        {/* header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <p className="text-[0.7rem] uppercase tracking-widest text-muted">Live shipment</p>
            <p className="font-display text-base font-bold text-ink">#SZ-48201</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-flame-50 px-3 py-1 text-xs font-semibold text-flame-700">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-flame-500" />
            On time
          </span>
        </div>

        {/* map + route */}
        <div className="relative bg-gradient-to-br from-surface to-brand-50/40">
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-60 [background-image:radial-gradient(var(--color-line)_1px,transparent_1px)] [background-size:22px_22px]"
          />
          <svg viewBox="0 0 428 250" className="relative h-56 w-full" role="img" aria-label="Delivery route">
            <defs>
              <linearGradient id="route-grad" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--color-brand-600)" />
                <stop offset="52%" stopColor="var(--color-glow-500)" />
                <stop offset="100%" stopColor="var(--color-flame-500)" />
              </linearGradient>
              <filter id="truck-shadow" x="-50%" y="-50%" width="200%" height="200%">
                <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="var(--color-brand-900)" floodOpacity="0.25" />
              </filter>
            </defs>

            {/* base track (full, faint) */}
            <path d={ROUTE} fill="none" stroke="var(--color-brand-200)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 10" opacity="0.7" />

            {/* progress line that draws in behind the truck */}
            <path d={ROUTE} fill="none" stroke="url(#route-grad)" strokeWidth="3.5" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1">
              <animate attributeName="stroke-dashoffset" values="1;0" dur={TRIP_DURATION} repeatCount="indefinite" calcMode="linear" />
            </path>

            {/* mid waypoint */}
            <g transform="translate(222 132)">
              <circle r="6" fill="var(--color-glow-500)" opacity="0.18">
                <animate attributeName="r" values="5;12;5" dur="2.6s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.3;0;0.3" dur="2.6s" repeatCount="indefinite" />
              </circle>
              <circle r="3.2" fill="#fff" stroke="var(--color-glow-500)" strokeWidth="2" />
            </g>

            {/* origin pin */}
            <g>
              <circle cx="30" cy="188" r="7" fill="var(--color-brand-600)" stroke="#fff" strokeWidth="2.5" />
              <circle cx="30" cy="188" r="11" fill="var(--color-brand-500)" opacity="0.2">
                <animate attributeName="r" values="8;18;8" dur="2.4s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.3;0;0.3" dur="2.4s" repeatCount="indefinite" />
              </circle>
            </g>

            {/* destination pin */}
            <g transform="translate(398 58)">
              <path d="M0 -17 C 9.5 -17 15 -10 15 -3 C 15 6 0 17 0 17 C 0 17 -15 6 -15 -3 C -15 -10 -9.5 -17 0 -17 Z" fill="var(--color-flame-500)" stroke="#fff" strokeWidth="2" />
              <circle cx="0" cy="-3" r="4.5" fill="#fff" />
            </g>

            {/* truck travelling the route */}
            <g filter="url(#truck-shadow)">
              <g transform="scale(1.25)">
                <ellipse cx="-2" cy="9" rx="14" ry="3" fill="var(--color-brand-700)" opacity="0.12" />
                <path d="M-24 -2 H-15 M-22 3 H-17" stroke="var(--color-flame-400)" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
                <rect x="-15" y="-9" width="16" height="14" rx="2.5" fill="var(--color-brand-600)" />
                <path d="M1 -4 H8 L13 1 V5 H1 Z" fill="var(--color-flame-500)" />
                <rect x="3" y="-2.5" width="4.5" height="3.5" rx="0.8" fill="#fff" opacity="0.85" />
                <circle cx="-9" cy="6.5" r="3" fill="var(--color-ink)" />
                <circle cx="-9" cy="6.5" r="1.2" fill="#fff" />
                <circle cx="8" cy="6.5" r="3" fill="var(--color-ink)" />
                <circle cx="8" cy="6.5" r="1.2" fill="#fff" />
              </g>
              <animateMotion dur={TRIP_DURATION} repeatCount="indefinite" rotate="auto" calcMode="linear">
                <mpath href="#hero-route-shadow" />
              </animateMotion>
            </g>
            <path id="hero-route-shadow" d={ROUTE} fill="none" stroke="none" />
          </svg>

          {/* location labels */}
          <span className="absolute bottom-6 left-5 rounded-pill bg-white px-2.5 py-1 text-[0.68rem] font-semibold text-ink shadow-soft ring-1 ring-line">
            Mumbai Hub
          </span>
          <span className="absolute right-5 top-5 rounded-pill bg-white px-2.5 py-1 text-[0.68rem] font-semibold text-ink shadow-soft ring-1 ring-line">
            Bengaluru
          </span>
        </div>

        {/* footer status */}
        <div className="flex items-center justify-between border-t border-line px-6 py-4">
          <span className="inline-flex items-center gap-2 text-sm text-muted">
            <CheckCircle2 className="h-4 w-4 text-brand-500" />
            Out for delivery
          </span>
          <span className="text-sm font-semibold text-ink">ETA 6:40 PM</span>
        </div>
      </div>

      {/* floating chip — savings (over upper-left of map) */}
      <motion.div
        animate={{ y: [0, -7, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -left-4 top-[6.5rem] hidden rounded-card border border-line bg-white p-3 shadow-float sm:block"
      >
        <p className="text-[0.62rem] font-medium uppercase tracking-wide text-muted">Shipping cost</p>
        <p className="font-display text-lg font-bold text-gradient">−35%</p>
      </motion.div>

      {/* floating chip — smart routing (over lower-right of map, clear of footer) */}
      <motion.div
        animate={{ y: [0, 7, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay: 0.6 }}
        className="absolute -right-4 bottom-[6rem] hidden items-center gap-2 rounded-pill border border-line bg-white px-4 py-2.5 shadow-float sm:flex"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-blue text-white">
          <Zap className="h-3.5 w-3.5" />
        </span>
        <span className="text-xs font-semibold text-ink">Smart routing applied</span>
      </motion.div>
    </motion.div>
  );
}
