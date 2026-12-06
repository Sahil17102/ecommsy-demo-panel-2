import { partnerSection } from "@/landing/config/content";
import { courierBrands, channelBrands, type Brand } from "@/landing/config/brands";
import { Container } from "@/landing/components/ui/Container";
import { Marquee } from "@/landing/components/ui/Marquee";
import { BrandLogo } from "@/landing/components/ui/BrandLogo";

function BrandPill({ brand }: { brand: Brand }) {
  return (
    <span className="mx-1 flex items-center gap-2.5 rounded-pill border border-line bg-white px-4 py-2.5 shadow-soft sm:px-5 sm:py-3">
      <BrandLogo brand={brand} size={26} />
      <span className="whitespace-nowrap text-sm font-semibold text-ink/80 sm:text-base">
        {brand.name}
      </span>
    </span>
  );
}

export function Partners() {
  return (
    <section className="border-y border-line bg-surface py-12 sm:py-14">
      <Container>
        <p className="mb-8 text-center text-xs font-semibold uppercase tracking-[0.16em] text-muted sm:text-sm">
          {partnerSection.title}
        </p>
      </Container>
      <div className="relative space-y-4">
        {/* edge fades */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-surface to-transparent sm:w-24" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-surface to-transparent sm:w-24" />
        <Marquee>
          {courierBrands.map((brand) => (
            <BrandPill key={brand.name} brand={brand} />
          ))}
        </Marquee>
        <Marquee reverse>
          {channelBrands.map((brand) => (
            <BrandPill key={brand.name} brand={brand} />
          ))}
        </Marquee>
      </div>
    </section>
  );
}
