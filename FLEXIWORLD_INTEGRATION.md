# Flexiworld customer API

Additive adapter for the supplied Customer API. Supports B2C creation,
pickup, cancellation, warehouse list/create/update/get, serviceability and live
rates, tracking polling and courier PDF labels.
No database migration or seed script is required. Existing providers are unchanged.

## Account configuration

Use the Flexiworld template in Admin > Service Providers > Add Provider. It starts
inactive. Set B2C credentials `email`, `password`, and `apiBaseUrl` to the confirmed
customer API URL (HTTPS, Flexiworld domain, `/api/v1/customer` path).
The supplied PDF specifies only `https://uat.flexiworld.in/api/v1/customer`.
There is deliberately no assumed production default. An operator can alternatively
set `FLEXIWORLD_API_BASE_URL` on the backend. Set `policyAccepted=true` only after
accepting the provider's shipping terms.

Courier metadata requires the confirmed numeric `courier_code` and existing
`serviceProviderId` binding. Optional `warehouse_code` / `rto_warehouse_code`
must match the shipment address. The adapter otherwise selects an exact warehouse
address match and creates the missing pickup/RTO warehouse through the documented
Customer API. Credentials also accept `warehouseCode` and `rtoWarehouseCode`.

## Production configuration

The production Customer API exposes live serviceability and rate quotes. Its tables
label weight as grams, but its examples and live pricing endpoint use kilograms;
Shiproxx converts its gram input to kilograms accordingly. The enabled production route is
Delhivery Flat 500g with Flexiworld courier code `1044`; the activation seed reuses
the existing priced 500g courier row and disables other Flexiworld couriers without
deleting their records. B2B and NDR actions remain unsupported because they are not
part of the supplied Customer API. Booking uses billing=delivery because Shiproxx's
provider contract has no separate billing address. Timeouts are not replayed;
reconcile uncertain bookings in Flexiworld before retrying.

## Verification

`npm run typecheck --workspace=server`

`node --import tsx --test server/tests/flexiworld.test.ts`

Tests mock HTTP: they create no shipments and change no wallets or databases.

## Deployment

The existing main-branch workflow deletes untracked files and frontend assets.
This integration does not alter or execute that workflow. Publish to an isolated
branch until a deployment that preserves the requested files/data is arranged.
Never commit account passwords or production tokens.
