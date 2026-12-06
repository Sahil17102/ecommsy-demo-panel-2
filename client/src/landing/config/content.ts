import {
  BarChart3,
  Boxes,
  CircleDollarSign,
  Cpu,
  Gauge,
  LayoutDashboard,
  MapPin,
  MessageCircle,
  PackageCheck,
  Plug,
  Radar,
  Route,
  ScanLine,
  Store,
  Truck,
  UploadCloud,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/* -------------------------------------------------------------------------- */
/*  Hero                                                                      */
/* -------------------------------------------------------------------------- */
export const hero = {
  eyebrow: "India's smartest shipping OS",
  titleLead: "Powering India's",
  titleAccent: "Fastest Growing Brands",
  subtitle:
    "Multi-courier shipping, automated fulfillment, real-time tracking, COD reconciliation and advanced analytics — built for B2B and B2C businesses.",
  trustNote: "No setup fees · Go live in hours · 15+ courier partners",
};

/* -------------------------------------------------------------------------- */
/*  Stats                                                                     */
/* -------------------------------------------------------------------------- */
export type Stat = {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  label: string;
};

export const stats: Stat[] = [
  { value: 1, suffix: "M+", label: "Orders Shipped" },
  { value: 15, suffix: "+", label: "Courier Partners" },
  { value: 99.2, suffix: "%", decimals: 1, label: "On-time Delivery" },
  { value: 15, prefix: "₹", suffix: "Cr+", label: "COD Processed" },
];

/* -------------------------------------------------------------------------- */
/*  Core feature blocks ("Scale Smarter")                                     */
/* -------------------------------------------------------------------------- */
export type FeatureBlock = {
  icon: LucideIcon;
  title: string;
  description: string;
  points: string[];
};

export const featureSection = {
  eyebrow: "Scale Smarter",
  title: "Built for faster growth",
  subtitle:
    "One platform to manage orders, courier partners, payments and customer experience — end to end.",
};

export const featureBlocks: FeatureBlock[] = [
  {
    icon: LayoutDashboard,
    title: "Complete Order Management",
    description:
      "Manage all your shipments from a single, powerful dashboard. Track orders in real-time and streamline your entire fulfillment process.",
    points: [
      "Bulk order processing and upload",
      "Real-time shipment tracking",
      "Automated label generation",
      "Multi-courier rate comparison",
    ],
  },
  {
    icon: BarChart3,
    title: "Advanced Analytics & Insights",
    description:
      "Make data-driven decisions with comprehensive analytics. Monitor performance metrics, delivery rates, and optimize shipping strategy.",
    points: [
      "Delivery performance metrics",
      "Cost analysis and savings reports",
      "RTO tracking and prevention",
      "Courier performance comparison",
    ],
  },
  {
    icon: Radar,
    title: "Smart Shipment Tracking",
    description:
      "Get complete visibility into every shipment with live tracking updates. Keep customers informed and reduce support queries.",
    points: [
      "Live shipment status updates",
      "Customer notification system",
      "Delivery exception alerts",
      "Proof of delivery management",
    ],
  },
  {
    icon: CircleDollarSign,
    title: "Integrated Payment & COD",
    description:
      "Simplify cash flow with automated COD remittance tracking and payment reconciliation across courier partners.",
    points: [
      "Automated COD reconciliation",
      "Payment tracking dashboard",
      "Remittance reports",
      "Multi-partner settlement",
    ],
  },
];

/* -------------------------------------------------------------------------- */
/*  Capabilities bento ("Everything You Need to Scale")                       */
/* -------------------------------------------------------------------------- */
export type Capability = {
  icon: LucideIcon;
  title: string;
  description: string;
};

export const capabilitySection = {
  eyebrow: "The toolkit",
  title: "Everything you need to scale",
  subtitle:
    "Every lever that moves shipping cost, speed and reliability — in one place.",
};

export const capabilities: Capability[] = [
  {
    icon: Plug,
    title: "Multi-Courier Integration",
    description: "Connect Delhivery, Blue Dart, XpressBees and 20+ partners instantly.",
  },
  {
    icon: Route,
    title: "Smart Courier Allocation",
    description: "AI-based selection for lowest RTO & fastest delivery.",
  },
  {
    icon: UploadCloud,
    title: "Bulk Order Upload",
    description: "Upload 1000+ orders via CSV in seconds.",
  },
  {
    icon: Wallet,
    title: "COD Reconciliation",
    description: "Automated payout tracking & wallet management.",
  },
  {
    icon: MapPin,
    title: "Real-Time Tracking",
    description: "Live shipment updates with branded tracking pages.",
  },
  {
    icon: Gauge,
    title: "Advanced Analytics",
    description: "Track RTO, NDR, delivery SLA and courier performance.",
  },
];

/* -------------------------------------------------------------------------- */
/*  Courier partners (marquee)                                                */
/* -------------------------------------------------------------------------- */
export const partnerSection = {
  title: "15+ courier partners & every major sales channel — one integration",
};

/* -------------------------------------------------------------------------- */
/*  AI & smart integrations                                                   */
/* -------------------------------------------------------------------------- */
export type IntegrationPanel = {
  icon: LucideIcon;
  badge: string;
  title: string;
  description: string;
  points: string[];
  accent: "brand" | "flame";
};

export const integrationSection = {
  eyebrow: "AI & Smart Integrations",
  title: "Intelligence baked into every shipment",
  subtitle:
    "From courier selection to customer comms — automation that quietly protects your margins.",
};

export const integrationPanels: IntegrationPanel[] = [
  {
    icon: Cpu,
    badge: "AI Engine",
    title: "AI-Powered Smart Routing",
    description:
      "Intelligent algorithm analyzes 50+ parameters in real-time to select the optimal courier partner for each shipment.",
    points: [
      "Predictive delivery time estimation",
      "Auto serviceability detection",
      "Dynamic pricing optimization",
      "Smart weight reconciliation",
    ],
    accent: "brand",
  },
  {
    icon: MessageCircle,
    badge: "Engagement",
    title: "WhatsApp Integration",
    description:
      "Keep customers engaged with automated WhatsApp notifications. Reduce WISMO calls by 70%.",
    points: [
      "Order confirmation messages",
      "Real-time tracking updates",
      "Delivery notifications with live ETA",
      "NDR alerts & customer actions",
      "Branded message templates",
    ],
    accent: "flame",
  },
];

/* -------------------------------------------------------------------------- */
/*  How it works                                                              */
/* -------------------------------------------------------------------------- */
export type Step = {
  icon: LucideIcon;
  title: string;
  description: string;
  tag: string;
};

export const howItWorksSection = {
  eyebrow: "How Searchcraft works",
  title: "From store to doorstep, in minutes",
  subtitle:
    "No engineering team, no messy integrations. Plug in your store, push your orders, and let Searchcraft pick the right courier, print labels and track every parcel automatically.",
};

export const steps: Step[] = [
  {
    icon: Store,
    title: "Connect Your Store",
    description: "One-click Shopify, WooCommerce & Magento integrations — orders sync automatically.",
    tag: "30+ integrations",
  },
  {
    icon: PackageCheck,
    title: "Create Shipment",
    description: "Auto-import or bulk upload thousands of orders and let AI assign the best courier.",
    tag: "Bulk CSV upload",
  },
  {
    icon: Truck,
    title: "Ship & Track",
    description: "Print labels, dispatch, and track every parcel live with branded customer updates.",
    tag: "Live tracking",
  },
];

/* -------------------------------------------------------------------------- */
/*  Live tracking demo                                                        */
/* -------------------------------------------------------------------------- */
export type TrackingEvent = {
  status: string;
  location: string;
  time: string;
  done: boolean;
};

export const trackingSection = {
  eyebrow: "Real-time tracking",
  title: "Track every shipment, end to end",
  subtitle:
    "Give customers a branded tracking page and cut WISMO support tickets. Try the live demo below.",
  demoAwb: "SZ48201IN",
  courier: { name: "Blue Dart", domain: "bluedart.com", color: "#003399" },
  events: [
    { status: "Order placed", location: "Mumbai, MH", time: "Jun 14, 09:12 AM", done: true },
    { status: "Picked up", location: "Mumbai Hub, MH", time: "Jun 14, 04:35 PM", done: true },
    { status: "In transit", location: "Pune Sorting Center, MH", time: "Jun 15, 02:10 AM", done: true },
    { status: "Out for delivery", location: "Bengaluru, KA", time: "Jun 16, 08:48 AM", done: true },
    { status: "Delivered", location: "Bengaluru, KA", time: "Expected by 6:40 PM", done: false },
  ] as TrackingEvent[],
};

/* -------------------------------------------------------------------------- */
/*  Volumetric weight calculator                                              */
/* -------------------------------------------------------------------------- */
export const calculatorSection = {
  eyebrow: "Free tool",
  title: "Volumetric weight calculator",
  subtitle:
    "Couriers bill the higher of actual and volumetric weight. Estimate your chargeable weight before you ship.",
  /** cm³ per kg divisors offered by courier modes. */
  divisors: [
    { label: "Air / Express (5000)", value: 5000 },
    { label: "Surface (4000)", value: 4000 },
    { label: "Premium (4500)", value: 4500 },
  ],
  defaults: { length: 30, width: 24, height: 15, actualWeight: 1.2, divisor: 5000 },
  unit: { dimension: "cm", weight: "kg" },
};

/* -------------------------------------------------------------------------- */
/*  Testimonials                                                              */
/* -------------------------------------------------------------------------- */
export type Testimonial = {
  quote: string;
  name: string;
  role: string;
};

export const testimonialSection = {
  eyebrow: "Loved by operators",
  title: "Brands ship faster with Searchcraft",
};

export const testimonials: Testimonial[] = [
  {
    quote:
      "Searchcraft has completely transformed our logistics operations. Multi-courier integration and smart routing have reduced shipping costs by 35%.",
    name: "Rajesh Agarwal",
    role: "CEO, FashionHub India",
  },
  {
    quote:
      "Integration was seamless and we were up and running within hours. Real-time tracking and automated NDR management significantly reduced RTO rates.",
    name: "Priya Sharma",
    role: "Operations Head, TechGadgets.com",
  },
  {
    quote:
      "Outstanding platform with exceptional support. We're shipping 5x more orders with the same team size.",
    name: "Amit Kumar",
    role: "Founder, HomeDecor Store",
  },
  {
    quote:
      "The analytics and reporting features are game-changing for data-driven shipping decisions.",
    name: "Sneha Mehta",
    role: "Co-founder, BeautyBazaar",
  },
];

/* -------------------------------------------------------------------------- */
/*  Pricing                                                                   */
/* -------------------------------------------------------------------------- */
export type Plan = {
  name: string;
  audience: string;
  price: string;
  priceNote: string;
  highlight: boolean;
  features: string[];
  cta: { label: string; href: string };
};

export const pricingSection = {
  eyebrow: "Simple pricing",
  title: "Pay for what you ship",
  subtitle: "Transparent per-shipment pricing that scales with your brand.",
};

export const plans: Plan[] = [
  {
    name: "Starter",
    audience: "Small Businesses",
    price: "₹29",
    priceNote: "per shipment",
    highlight: false,
    features: [
      "Multi-courier rate comparison",
      "Real-time shipment tracking",
      "Automated label generation",
      "COD reconciliation dashboard",
      "Email & chat support",
    ],
    cta: { label: "Start Shipping Now", href: "#get-started" },
  },
  {
    name: "Growth",
    audience: "Scaling Brands",
    price: "Custom",
    priceNote: "tailored to your volume",
    highlight: true,
    features: [
      "Everything in Starter",
      "AI-powered smart routing",
      "WhatsApp notification suite",
      "Dedicated account manager",
      "Priority remittance & settlements",
      "Advanced analytics & SLA reports",
    ],
    cta: { label: "Contact Sales", href: "#contact" },
  },
];

/* -------------------------------------------------------------------------- */
/*  Closing CTA                                                               */
/* -------------------------------------------------------------------------- */
export const ctaBanner = {
  title: "Ready to transform your shipping?",
  subtitle: "Join 10+ brands already using Searchcraft.",
  button: { label: "Get Started Today", href: "#get-started" },
};

/* -------------------------------------------------------------------------- */
/*  Footer                                                                    */
/* -------------------------------------------------------------------------- */
export type FooterColumn = { title: string; links: { label: string; href: string }[] };

export const footerColumns: FooterColumn[] = [
  {
    title: "Product",
    links: [
      { label: "Home", href: "#home" },
      { label: "Services", href: "#services" },
      { label: "Why Searchcraft", href: "#why" },
      { label: "Pricing", href: "#pricing" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Track Shipment", href: "#tracking" },
      { label: "Volumetric Calculator", href: "#calculator" },
      { label: "Shipedia", href: "#hub" },
      { label: "Blogs", href: "#hub" },
      { label: "FAQ", href: "#hub" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Contact Us", href: "#contact" },
      { label: "Refund Policy", href: "#refund" },
      { label: "Privacy Policy", href: "#privacy" },
      { label: "Terms & Conditions", href: "#terms" },
    ],
  },
];

/** Decorative icon used in the footer brand lockup. */
export const footerBrandIcon = Boxes;
/** Spare icon kept for the tracking visual in the hero. */
export const trackingIcon = ScanLine;
