# Shiproxx — Go-Live Feature Roadmap

Status of the 11 product requirements. Foundations noted from the codebase audit
(shipzee is a full-feature fork of dream-services; same architecture:
`server/` Express+Drizzle, `client/` seller panel, `admin/` admin panel).

---

## 🚧 In progress (parallel worktrees, branched off `main`)

| Feature | Branch | Worktree |
|---|---|---|
| Webhook UI + Public API + API docs (dev portal) | `feat/webhooks-api-devportal` | `../shipzee-wt/webhooks` |
| Summaries + Reports (daily / state / product / courier / zone, both panels) | `feat/summaries-reports` | `../shipzee-wt/reports` |
| RBAC — complete team roles & permissions | `feat/rbac` | `../shipzee-wt/rbac` |
| RTO risk warning / order markup at creation | `feat/rto-risk-warning` | `../shipzee-wt/rto` |

Merge order suggestion: rto → reports → rbac → webhooks (schema touches: rbac adds
permission model, webhooks adds `api_keys`; reconcile migrations at merge).

---

## 📋 Backlog (build after go-live features land)

### 1. Credit note (excess deduction → wallet or bank)
- **Have:** wallet ledger (`wallets`, `wallet_transactions`), admin manual credit/debit adjust, freight/lost-shipment refunds to wallet.
- **Build:** a formal credit-note entity + issuance flow that can route to wallet **or bank**. Bank payout does not exist at all today (`bank_accounts` is KYC-only, nothing pays out). Needs a payout rail (Razorpay Payouts / bank transfer) for the bank option.

### 3. Early remittance + charge
- **Have:** COD remittance system (`cod_remittances`), credits COD to **wallet**; settlement CSV flow.
- **Build:** an "early/instant remittance" option and the associated fee/charge. No early-remit concept or fee exists.

### 5. Reverse order (return pickup, customer → seller)
- **Have:** passive reverse-pickup **status mapping** only (`courierStatusMap.ts`).
- **Build:** reverse order type in single + bulk creation UI, order field/service support, and a `createReverse` method on courier providers. Fully greenfield in the create flow.

### 8. Insurance (order-level shipment protection)
- **Have:** B2B rate-calculator ROV/insurance toggle only (`b2bRateCalculation.ts`, `rovPercent`).
- **Build:** real order-level insured value + insurance charge persistence on `orders`, insurance in B2C flow, and an insurance provider/API.

### 9. Payments & comms
- **9a. Razorpay — ENABLE:** fully coded (recharge order + HMAC verify) but switched off — routes commented in `server/src/routes/wallets.ts`, client `RECHARGE_ENABLED=false`. Enable + test.
- **9b. WhatsApp — wire provider:** notification abstraction + templates ready (`notificationEvents.ts`), but send path is a commented no-op and `whatsapp.ts` doesn't exist. Add provider (Meta Cloud / WATI / Gupshup), uncomment dispatch, flip `defaultEnabled`.
- **9c. SMS — greenfield:** none today (OTP is email-only via Brevo). Add a gateway (MSG91 / Twilio / Fast2SMS) as a new channel.

### 10b. Franchisee / geographic assignment (pincode / city / state)
- **Have:** nothing for franchisees. "franchise" in code = the platform's own Xpressbees courier accounts. Geo tables (`locations`, zones) exist for serviceability/pricing only.
- **Build:** franchisee model + role, and assignment of users/territories at pincode/city/state level. Greenfield.
- (Team-member RBAC portion is being handled now under `feat/rbac`.)

### 11. Shopify + WooCommerce
- **Have:** nothing functional — landing-page marketing + an onboarding "interest" checkbox only. **No sales-channel/store framework exists** (the provider framework is for couriers, not stores).
- **Build:** a sales-channel/store-connect abstraction first, then Shopify (OAuth app + order import) and WooCommerce (REST API keys + order import). Largest greenfield effort.
