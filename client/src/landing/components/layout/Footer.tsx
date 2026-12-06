import { Mail, Phone } from "lucide-react";
import { footerColumns } from "@/landing/config/content";
import { site } from "@/landing/config/site";
import { Container } from "@/landing/components/ui/Container";
import { Logo } from "@/landing/components/ui/Logo";

export function Footer() {
  return (
    <footer id="contact" className="border-t border-white/10 bg-ink-950 text-white">
      <Container className="py-16">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_2fr]">
          {/* brand + contact */}
          <div className="flex flex-col gap-5">
            <Logo tone="light" />
            <p className="max-w-sm text-sm leading-relaxed text-brand-100/70">
              {site.description}
            </p>
            <div className="flex flex-col gap-2.5 text-sm">
              <a
                href={`tel:${site.contact.phone.replace(/\s|-/g, "")}`}
                className="inline-flex items-center gap-2.5 text-brand-100/80 transition-colors hover:text-white"
              >
                <Phone className="h-4 w-4 text-flame-300" />
                {site.contact.phone}
              </a>
              <a
                href={`mailto:${site.contact.email}`}
                className="inline-flex items-center gap-2.5 text-brand-100/80 transition-colors hover:text-white"
              >
                <Mail className="h-4 w-4 text-flame-300" />
                {site.contact.email}
              </a>
            </div>
            <div className="flex gap-3">
              {site.social.map((social) => {
                const Icon = social.icon;
                return (
                  <a
                    key={social.label}
                    href={social.href}
                    aria-label={social.label}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-brand-100 transition-colors hover:bg-brand-gradient hover:text-white"
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </a>
                );
              })}
            </div>
          </div>

          {/* link columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {footerColumns.map((column) => (
              <div key={column.title} className="flex flex-col gap-3.5">
                <h4 className="text-sm font-semibold uppercase tracking-wider text-white/90">
                  {column.title}
                </h4>
                <ul className="flex flex-col gap-2.5">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className="text-sm text-brand-100/70 transition-colors hover:text-flame-300"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-7 text-xs text-brand-100/60 sm:flex-row">
          <p>
            © 2024 {site.domain}. All rights reserved.
          </p>
          <p className="inline-flex items-center gap-1.5">
            Built for speed
            <span className="h-1 w-1 rounded-full bg-flame-400" />
            {site.tagline}
          </p>
        </div>
      </Container>
    </footer>
  );
}
