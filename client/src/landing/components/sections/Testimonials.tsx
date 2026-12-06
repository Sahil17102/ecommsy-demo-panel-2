import { Quote, Star } from "lucide-react";
import { testimonials, testimonialSection, type Testimonial } from "@/landing/config/content";
import { Section } from "@/landing/components/ui/Section";
import { Container } from "@/landing/components/ui/Container";
import { SectionHeading } from "@/landing/components/ui/SectionHeading";
import { Marquee } from "@/landing/components/ui/Marquee";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

function TestimonialCard({ item }: { item: Testimonial }) {
  return (
    <figure className="mx-3 flex w-[20rem] flex-col gap-4 rounded-xl2 border border-line bg-white p-7 shadow-soft sm:w-[24rem]">
      <div className="flex items-center justify-between">
        <Quote className="h-8 w-8 text-brand-200" />
        <div className="flex gap-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} className="h-4 w-4 fill-flame-400 text-flame-400" />
          ))}
        </div>
      </div>
      <blockquote className="text-[0.95rem] leading-relaxed text-ink/80">
        “{item.quote}”
      </blockquote>
      <figcaption className="mt-auto flex items-center gap-3 border-t border-line pt-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-gradient font-display text-sm font-bold text-white">
          {initials(item.name)}
        </span>
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{item.name}</span>
          <span className="text-xs text-muted">{item.role}</span>
        </span>
      </figcaption>
    </figure>
  );
}

export function Testimonials() {
  return (
    <Section>
      <Container>
        <SectionHeading
          eyebrow={testimonialSection.eyebrow}
          title={testimonialSection.title}
        />
      </Container>
      <div className="relative mt-14">
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-20 bg-gradient-to-r from-canvas to-transparent sm:w-32" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-20 bg-gradient-to-l from-canvas to-transparent sm:w-32" />
        <Marquee>
          {testimonials.map((item) => (
            <TestimonialCard key={item.name} item={item} />
          ))}
        </Marquee>
      </div>
    </Section>
  );
}
