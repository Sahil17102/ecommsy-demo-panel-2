/**
 * Permission catalogue for STAFF ADMIN users (role === "admin").
 *
 * This is distinct from the seller-panel RBAC in `./permissions.ts` (which
 * governs a seller's own sub-accounts). This catalogue governs what a platform
 * staff admin may do across the sellers assigned to them.
 *
 * Single source of truth — the admin frontend mirrors this same shape in
 * `admin/src/features/admin-staff/permissions.ts`. Keep them in sync.
 *
 * Conventions:
 * - Keys are `<resource>.<action>` (e.g. "wallet.adjust").
 * - Permissions gate ACTIONS and SENSITIVE READS. Plain list views and
 *   non-sensitive reads of in-scope sellers are baseline (no permission needed).
 * - Superadmin bypasses every check.
 * - `sensitive: true` flags actions that are irreversible, financial, or expose
 *   PII — the UI marks these with a warning glyph.
 */

export interface AdminPermissionDef {
  key: string;
  group: AdminPermissionGroup;
  label: string;
  description: string;
  sensitive?: boolean;
}

export type AdminPermissionGroup =
  | "Orders"
  | "Wallet"
  | "KYC"
  | "Bank Accounts"
  | "COD Remittance"
  | "Invoices"
  | "Support Tickets"
  | "Sellers"
  | "Reports"
  | "Dashboard";

export const ADMIN_PERMISSIONS = {
  // Orders
  ORDER_UPDATE_STATUS: "order.update_status",
  ORDER_CANCEL: "order.cancel",
  ORDER_MANAGE_NDR: "order.manage_ndr",
  ORDER_MANAGE_RTO: "order.manage_rto",

  // Wallet
  WALLET_VIEW: "wallet.view",
  WALLET_VIEW_TRANSACTIONS: "wallet.view_transactions",
  WALLET_ADJUST: "wallet.adjust",

  // KYC
  KYC_VIEW: "kyc.view",
  KYC_VIEW_DOCUMENTS: "kyc.view_documents",
  KYC_APPROVE: "kyc.approve",
  KYC_REJECT: "kyc.reject",

  // Bank accounts
  BANK_ACCOUNT_VIEW: "bankaccount.view",
  BANK_ACCOUNT_APPROVE: "bankaccount.approve",
  BANK_ACCOUNT_REJECT: "bankaccount.reject",

  // COD remittance
  COD_REMITTANCE_VIEW: "codremittance.view",
  COD_REMITTANCE_CREDIT_MANUALLY: "codremittance.credit_manually",
  COD_REMITTANCE_CONFIRM_SETTLEMENT: "codremittance.confirm_settlement",
  COD_REMITTANCE_UPDATE_NOTES: "codremittance.update_notes",
  COD_REMITTANCE_EXPORT: "codremittance.export",

  // Invoices
  INVOICE_VIEW: "invoice.view",
  INVOICE_DOWNLOAD: "invoice.download",
  INVOICE_GENERATE: "invoice.generate",
  INVOICE_VOID: "invoice.void",

  // Support tickets
  SUPPORT_TICKET_REPLY: "supportticket.reply",
  SUPPORT_TICKET_UPDATE_STATUS: "supportticket.update_status",

  // Seller management
  SELLER_TOGGLE_ACTIVE: "seller.toggle_active",
  SELLER_UPDATE_PLAN: "seller.update_plan",
  SELLER_MANAGE_TEAM_MEMBERS: "seller.manage_team_members",
  SELLER_RESET_PASSWORD: "seller.reset_password",

  // Reports
  REPORT_GENERATE: "report.generate",
  REPORT_PREVIEW: "report.preview",

  // Dashboard
  DASHBOARD_VIEW_FINANCIALS: "dashboard.view_financials",
} as const;

export type AdminPermissionKey = (typeof ADMIN_PERMISSIONS)[keyof typeof ADMIN_PERMISSIONS];

export const ADMIN_PERMISSION_CATALOGUE: AdminPermissionDef[] = [
  // Orders
  {
    key: ADMIN_PERMISSIONS.ORDER_UPDATE_STATUS,
    group: "Orders",
    label: "Update order status",
    description: "Manually change an order's status — cannot be undone.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.ORDER_CANCEL,
    group: "Orders",
    label: "Cancel orders",
    description: "Cancel a placed order on behalf of the seller.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.ORDER_MANAGE_NDR,
    group: "Orders",
    label: "Handle failed deliveries (NDR)",
    description: "Take action on non-delivery events — re-attempt, RTO, etc.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.ORDER_MANAGE_RTO,
    group: "Orders",
    label: "Handle returns (RTO)",
    description: "Update the return-to-origin phase manually.",
    sensitive: true,
  },

  // Wallet
  {
    key: ADMIN_PERMISSIONS.WALLET_VIEW,
    group: "Wallet",
    label: "View wallet balance",
    description: "See the seller's current prepaid balance.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.WALLET_VIEW_TRANSACTIONS,
    group: "Wallet",
    label: "View wallet history",
    description: "See full transaction ledger (credits and debits).",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.WALLET_ADJUST,
    group: "Wallet",
    label: "Add or deduct money",
    description: "Manually credit or debit the seller's wallet — direct financial impact.",
    sensitive: true,
  },

  // KYC
  {
    key: ADMIN_PERMISSIONS.KYC_VIEW,
    group: "KYC",
    label: "View KYC status",
    description: "See document submission status and progress.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.KYC_VIEW_DOCUMENTS,
    group: "KYC",
    label: "View / download KYC documents",
    description: "Open ID scans, business proofs, and other PII documents.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.KYC_APPROVE,
    group: "KYC",
    label: "Approve KYC",
    description: "Approve documents — irreversible, unblocks the seller.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.KYC_REJECT,
    group: "KYC",
    label: "Reject KYC",
    description: "Reject submitted documents with a reason.",
    sensitive: true,
  },

  // Bank accounts
  {
    key: ADMIN_PERMISSIONS.BANK_ACCOUNT_VIEW,
    group: "Bank Accounts",
    label: "View bank account details",
    description: "Exposes account numbers, IFSC, UPI handles.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.BANK_ACCOUNT_APPROVE,
    group: "Bank Accounts",
    label: "Approve bank accounts",
    description: "Enable a bank account to receive payouts.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.BANK_ACCOUNT_REJECT,
    group: "Bank Accounts",
    label: "Reject bank accounts",
    description: "Reject a submitted bank account with a reason.",
    sensitive: true,
  },

  // COD remittance
  {
    key: ADMIN_PERMISSIONS.COD_REMITTANCE_VIEW,
    group: "COD Remittance",
    label: "View COD remittances",
    description: "See pending and credited COD collections.",
  },
  {
    key: ADMIN_PERMISSIONS.COD_REMITTANCE_CREDIT_MANUALLY,
    group: "COD Remittance",
    label: "Credit COD manually",
    description: "Manually mark a remittance as credited to the seller's wallet.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    group: "COD Remittance",
    label: "Confirm batch COD settlement",
    description: "Process a CSV batch settlement — affects multiple sellers at once.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.COD_REMITTANCE_UPDATE_NOTES,
    group: "COD Remittance",
    label: "Update remittance notes",
    description: "Edit the notes attached to a remittance entry.",
  },
  {
    key: ADMIN_PERMISSIONS.COD_REMITTANCE_EXPORT,
    group: "COD Remittance",
    label: "Export remittance CSV",
    description: "Download remittance data as a CSV file.",
  },

  // Invoices
  {
    key: ADMIN_PERMISSIONS.INVOICE_VIEW,
    group: "Invoices",
    label: "View invoices",
    description: "See invoice list and order breakdowns.",
  },
  {
    key: ADMIN_PERMISSIONS.INVOICE_DOWNLOAD,
    group: "Invoices",
    label: "Download invoices",
    description: "Download invoice PDF or CSV files.",
  },
  {
    key: ADMIN_PERMISSIONS.INVOICE_GENERATE,
    group: "Invoices",
    label: "Generate invoices",
    description: "Manually create an invoice for a seller.",
  },
  {
    key: ADMIN_PERMISSIONS.INVOICE_VOID,
    group: "Invoices",
    label: "Void invoices",
    description: "Cancel an issued invoice — irreversible.",
    sensitive: true,
  },

  // Support tickets
  {
    key: ADMIN_PERMISSIONS.SUPPORT_TICKET_REPLY,
    group: "Support Tickets",
    label: "Reply to tickets",
    description: "Send messages back to the seller on a ticket.",
  },
  {
    key: ADMIN_PERMISSIONS.SUPPORT_TICKET_UPDATE_STATUS,
    group: "Support Tickets",
    label: "Change ticket status",
    description: "Update priority, status (open/resolved/closed).",
  },

  // Seller management
  {
    key: ADMIN_PERMISSIONS.SELLER_TOGGLE_ACTIVE,
    group: "Sellers",
    label: "Activate / deactivate sellers",
    description: "Block or unblock the seller from all operations.",
    sensitive: true,
  },
  {
    key: ADMIN_PERMISSIONS.SELLER_UPDATE_PLAN,
    group: "Sellers",
    label: "Change pricing plan",
    description: "Move a seller between pricing plans.",
  },
  {
    key: ADMIN_PERMISSIONS.SELLER_MANAGE_TEAM_MEMBERS,
    group: "Sellers",
    label: "Manage seller team members",
    description: "Add or remove sub-accounts for a seller.",
  },
  {
    key: ADMIN_PERMISSIONS.SELLER_RESET_PASSWORD,
    group: "Sellers",
    label: "Reset seller password",
    description: "Force a new password — account takeover risk.",
    sensitive: true,
  },

  // Reports
  {
    key: ADMIN_PERMISSIONS.REPORT_GENERATE,
    group: "Reports",
    label: "Generate reports",
    description: "Build and download CSV reports across orders.",
  },
  {
    key: ADMIN_PERMISSIONS.REPORT_PREVIEW,
    group: "Reports",
    label: "Preview report counts",
    description: "See matching row counts before downloading.",
  },

  // Dashboard
  {
    key: ADMIN_PERMISSIONS.DASHBOARD_VIEW_FINANCIALS,
    group: "Dashboard",
    label: "View financial KPIs on dashboard",
    description:
      "Show revenue, COD, wallet totals on the dashboard. Without this, only operational stats are visible.",
    sensitive: true,
  },
];

export const ADMIN_PERMISSION_KEYS: string[] = ADMIN_PERMISSION_CATALOGUE.map((p) => p.key);
const ADMIN_PERMISSION_KEY_SET = new Set(ADMIN_PERMISSION_KEYS);

export function isValidAdminPermission(key: string): boolean {
  return ADMIN_PERMISSION_KEY_SET.has(key);
}

// ── Built-in role presets ──
// Names are stable identifiers used by the seed; descriptions are user-facing.

export const BUILT_IN_ADMIN_PRESETS: Array<{
  name: string;
  description: string;
  permissions: string[];
}> = [
  {
    name: "View only",
    description: "Can browse data for assigned sellers but cannot make any changes.",
    permissions: [],
  },
  {
    name: "Customer Support",
    description: "Reply to tickets and view KYC status. No financial actions.",
    permissions: [
      ADMIN_PERMISSIONS.SUPPORT_TICKET_REPLY,
      ADMIN_PERMISSIONS.SUPPORT_TICKET_UPDATE_STATUS,
      ADMIN_PERMISSIONS.KYC_VIEW,
    ],
  },
  {
    name: "Operations",
    description: "Manage orders, NDR/RTO, COD, invoices. Wallet and KYC are read-only.",
    permissions: [
      ADMIN_PERMISSIONS.ORDER_UPDATE_STATUS,
      ADMIN_PERMISSIONS.ORDER_CANCEL,
      ADMIN_PERMISSIONS.ORDER_MANAGE_NDR,
      ADMIN_PERMISSIONS.ORDER_MANAGE_RTO,
      ADMIN_PERMISSIONS.COD_REMITTANCE_VIEW,
      ADMIN_PERMISSIONS.COD_REMITTANCE_UPDATE_NOTES,
      ADMIN_PERMISSIONS.COD_REMITTANCE_EXPORT,
      ADMIN_PERMISSIONS.INVOICE_VIEW,
      ADMIN_PERMISSIONS.INVOICE_DOWNLOAD,
      ADMIN_PERMISSIONS.INVOICE_GENERATE,
      ADMIN_PERMISSIONS.WALLET_VIEW,
      ADMIN_PERMISSIONS.WALLET_VIEW_TRANSACTIONS,
      ADMIN_PERMISSIONS.KYC_VIEW,
      ADMIN_PERMISSIONS.SUPPORT_TICKET_REPLY,
      ADMIN_PERMISSIONS.REPORT_PREVIEW,
      ADMIN_PERMISSIONS.REPORT_GENERATE,
    ],
  },
  {
    name: "Manager",
    description: "Almost everything — except adjusting wallets and changing seller plans.",
    permissions: ADMIN_PERMISSION_CATALOGUE.map((p) => p.key).filter(
      (k) =>
        k !== ADMIN_PERMISSIONS.WALLET_ADJUST &&
        k !== ADMIN_PERMISSIONS.SELLER_UPDATE_PLAN &&
        k !== ADMIN_PERMISSIONS.SELLER_RESET_PASSWORD,
    ),
  },
];
