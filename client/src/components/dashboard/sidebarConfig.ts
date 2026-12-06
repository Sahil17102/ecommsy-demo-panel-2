import {
  Home,
  ShoppingCart,
  LayoutDashboard,
  BarChart3,
  Receipt,
  ArrowLeftRight,
  Briefcase,
  Settings,
  HelpCircle,
  Plus,
  Building2,
  UserRound,
  PackageX,
  RotateCcw,
  Wallet,
  Banknote,
  List,
  Calculator,
  Search,
  CreditCard,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavChildItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Render as a CTA button instead of a link */
  isAction?: boolean;
  /** Permission required to see this item (owners always pass). */
  permission?: Permission;
}

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  children?: NavChildItem[];
  /** Permission required to see this item (owners always pass). */
  permission?: Permission;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    label: "Main",
    items: [
      { label: "Dashboard", href: "/analytics", icon: LayoutDashboard },
      { label: "Home", href: "/home", icon: Home },
      {
        label: "Orders",
        href: "/orders",
        icon: ShoppingCart,
        permission: "orders.view",
        children: [
          { label: "Create Order", href: "/orders/create", icon: Plus, isAction: true, permission: "orders.create" },
          { label: "All Orders", href: "/orders", icon: List, permission: "orders.view" },
          { label: "B2B Orders", href: "/orders/b2b", icon: Building2, permission: "orders.view" },
          { label: "B2C Orders", href: "/orders/b2c", icon: UserRound, permission: "orders.view" },
        ],
      },
    ],
  },
  {
    label: "Analytics",
    items: [
      { label: "Reports", href: "/reports", icon: BarChart3, permission: "reports.view" },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Wallet", href: "/wallet", icon: Wallet, permission: "wallet.view" },
      { label: "COD Remittance", href: "/cod-remittance", icon: Banknote, permission: "remittance.view" },
      { label: "Billings", href: "/billings", icon: Receipt, permission: "billing.view" },
      // { label: "Reconciliation", href: "/reconciliation", icon: Scale },
    ],
  },
  {
    label: "Other",
    items: [
      {
        label: "Operations",
        href: "/operations",
        icon: ArrowLeftRight,
        children: [
          { label: "NDR", href: "/operations/ndr", icon: PackageX, permission: "ndr.view" },
          { label: "RTO", href: "/operations/rto", icon: RotateCcw, permission: "rto.view" },
        ],
      },
      {
        label: "Tools",
        href: "/tools",
        icon: Briefcase,
        children: [
          { label: "Rate Card", href: "/tools/rate-card", icon: CreditCard },
          { label: "Rate Calculator", href: "/tools/rate-calculator", icon: Calculator },
          { label: "Order Tracking", href: "/tools/order-tracking", icon: Search },
        ],
      },
      { label: "Team Members", href: "/settings/user-management", icon: Users, permission: "team.manage" },
      { label: "Help & Support", href: "/support", icon: HelpCircle },
    ],
  },
];

export const bottomNavItems: NavItem[] = [
  { label: "Settings", href: "/settings", icon: Settings },
];

/**
 * Filters nav groups/items/children by a permission predicate (owners always
 * pass — the predicate handles that). Children are filtered first; a parent
 * that had children but has none left is dropped. Empty groups are removed.
 */
export function filterNavGroups(
  groups: NavGroup[],
  can: (permission: Permission) => boolean,
): NavGroup[] {
  return groups
    .map((group) => {
      const items = group.items
        .map((item) => {
          if (item.permission && !can(item.permission)) return null;
          if (!item.children) return item;
          const children = item.children.filter(
            (child) => !child.permission || can(child.permission),
          );
          if (children.length === 0) return null;
          return { ...item, children };
        })
        .filter((item): item is NavItem => item !== null);
      return { ...group, items };
    })
    .filter((group) => group.items.length > 0);
}

/** Find the label of the currently active nav item */
export function getActiveLabel(pathname: string): string {
  const allItems = [...navGroups.flatMap((g) => g.items), ...bottomNavItems];
  // Check children first for more specific matches
  for (const item of allItems) {
    if (item.children) {
      for (const child of item.children) {
        if (pathname.startsWith(child.href)) return child.label;
      }
    }
  }
  for (const item of allItems) {
    if (item.href === "/home" && pathname === "/home") return item.label;
    if (item.href !== "/home" && pathname.startsWith(item.href)) return item.label;
  }
  return "Home";
}
