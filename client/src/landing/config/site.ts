import type { ComponentType } from "react";
import { LinkedinIcon } from "@/landing/components/icons/LinkedinIcon";

type IconComponent = ComponentType<{ className?: string }>;

export type NavLink = {
  label: string;
  href: string;
  children?: { label: string; href: string }[];
};

export type CtaLink = { label: string; href: string };

export interface SiteConfig {
  name: string;
  tagline: string;
  domain: string;
  description: string;
  contact: { phone: string; email: string };
  social: { label: string; href: string; icon: IconComponent }[];
  cta: {
    primary: CtaLink;
    login: CtaLink;
    join: CtaLink;
  };
}

export const site: SiteConfig = {
  name: "Searchcraft",
  tagline: "The Next Move in Logistics.",
  domain: "searchcraftdigital.com",
  description:
    "Multi-courier shipping, automated fulfillment, real-time tracking, COD reconciliation and advanced analytics built for B2B and B2C businesses.",
  contact: {
    phone: "+91 89298 90298",
    email: "support@searchcraftdigital.com",
  },
  social: [{ label: "LinkedIn", href: "#linkedin", icon: LinkedinIcon }],
  cta: {
    primary: { label: "Start Shipping Now", href: "/signup" },
    login: { label: "Login", href: "/signup" },
    join: { label: "Join Us", href: "/signup" },
  },
};

export const nav: NavLink[] = [
  { label: "Home", href: "#home" },
  {
    label: "Services",
    href: "#services",
    children: [
      { label: "Searchcraft Priority", href: "#services" },
      { label: "COD Delivery", href: "#services" },
      { label: "Searchcraft Buddies", href: "#services" },
      { label: "Warehouse Services", href: "#services" },
      { label: "Dark Store Services", href: "#services" },
    ],
  },
  { label: "Why Searchcraft", href: "#why" },
  {
    label: "Information Hub",
    href: "#hub",
    children: [
      { label: "Track Shipment", href: "#tracking" },
      { label: "Volumetric Weight Calculator", href: "#calculator" },
      { label: "Shipedia", href: "#hub" },
      { label: "FAQ", href: "#hub" },
      { label: "Blogs", href: "#hub" },
    ],
  },
  { label: "Contact Us", href: "#contact" },
];
