/** Brand directory used for logo marquees and integration visuals. */
export type Brand = {
  name: string;
  domain: string;
  /** Fallback swatch colour when the logo image fails to load. */
  color: string;
};

export const courierBrands: Brand[] = [
  { name: "Blue Dart", domain: "bluedart.com", color: "#003399" },
  { name: "Delhivery", domain: "delhivery.com", color: "#D42F2F" },
  { name: "DTDC", domain: "dtdc.in", color: "#E31E24" },
  { name: "XpressBees", domain: "xpressbees.com", color: "#F5A623" },
  { name: "Ekart", domain: "ekartlogistics.com", color: "#2874F0" },
  { name: "Shadowfax", domain: "shadowfax.in", color: "#5C2D91" },
  { name: "Ecom Express", domain: "ecomexpress.in", color: "#00A859" },
  { name: "Amazon Shipping", domain: "amazon.in", color: "#FF9900" },
];

export const channelBrands: Brand[] = [
  { name: "Shopify", domain: "shopify.com", color: "#96BF48" },
  { name: "WooCommerce", domain: "woocommerce.com", color: "#96588A" },
  { name: "Magento", domain: "magento.com", color: "#EE672F" },
  { name: "Amazon", domain: "amazon.com", color: "#FF9900" },
  { name: "Flipkart", domain: "flipkart.com", color: "#2874F0" },
  { name: "Meesho", domain: "meesho.com", color: "#F43397" },
  { name: "OpenCart", domain: "opencart.com", color: "#23A8E0" },
];

/** Store platforms surfaced in the "Connect your store" step. */
export const storePlatforms: Brand[] = [
  { name: "Shopify", domain: "shopify.com", color: "#96BF48" },
  { name: "WooCommerce", domain: "woocommerce.com", color: "#96588A" },
  { name: "Magento", domain: "magento.com", color: "#EE672F" },
];
