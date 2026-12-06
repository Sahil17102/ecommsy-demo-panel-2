import { Navbar } from "@/landing/components/layout/Navbar";
import { Footer } from "@/landing/components/layout/Footer";
import { Hero } from "@/landing/components/sections/Hero";
import { Stats } from "@/landing/components/sections/Stats";
import { Partners } from "@/landing/components/sections/Partners";
import { Features } from "@/landing/components/sections/Features";
import { Capabilities } from "@/landing/components/sections/Capabilities";
import { Integrations } from "@/landing/components/sections/Integrations";
import { HowItWorks } from "@/landing/components/sections/HowItWorks";
import { Tracking } from "@/landing/components/sections/Tracking";
import { WeightCalculator } from "@/landing/components/sections/WeightCalculator";
import { Testimonials } from "@/landing/components/sections/Testimonials";
import { Pricing } from "@/landing/components/sections/Pricing";
import { CtaBanner } from "@/landing/components/sections/CtaBanner";

export function Landing() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <Navbar />
      <main>
        <Hero />
        <Stats />
        <Partners />
        <Features />
        <Capabilities />
        <Integrations />
        <HowItWorks />
        <Tracking />
        <WeightCalculator />
        <Testimonials />
        <Pricing />
        <CtaBanner />
      </main>
      <Footer />
    </div>
  );
}

