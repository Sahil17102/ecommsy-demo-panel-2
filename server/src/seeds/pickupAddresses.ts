import dotenv from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { pickupAddresses, users } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedPickupAddresses]";

/**
 * Seeds a seller's pickup addresses from a Shiprocket `shipping_address` dump so
 * the order-create and label flows have realistic warehouses to pick from.
 *
 * Usage:
 *   npm run seed:pickup-addresses -- --email=seller@example.com
 *   npm run seed:pickup-addresses -- --email=seller@example.com --dry-run
 *
 * --email is required: defaulting to "some seller" quietly loads a stranger's
 * account. Rows are matched on (userId, nickname), so re-running refreshes
 * rather than duplicates.
 */

/** Verbatim Shiprocket payload — only the fields we map are kept. */
type ShiprocketAddress = {
  id: number;
  pickup_location: string;
  address_type: string | null;
  address: string;
  address_2: string;
  instruction?: string;
  city: string;
  state: string;
  country: string;
  pin_code: string;
  email: string;
  phone: string;
  name: string;
  gstin: string | null;
  status: number;
  lat: string | null;
  long: string | null;
  rto_address_id: number;
  associated_rto_address?: Record<string, unknown>;
  is_primary_location: number;
  role: string | null;
};

const SOURCE: ShiprocketAddress[] = [
  {
    id: 18643405,
    pickup_location: "warehouse-1",
    address_type: "",
    address: "House No 4477/54 Regharpura",
    address_2: "Tanga Chowk",
    instruction: "",
    city: "Central Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110005",
    email: "care.mobileinkart@gmail.com",
    phone: "9891892891",
    name: "Mobile In Kart",
    gstin: "",
    status: 2,
    lat: "28.6550458",
    long: "77.1888201",
    rto_address_id: 18643405,
    is_primary_location: 1,
    role: "Warehouse Assistant",
  },
  {
    id: 66391028,
    pickup_location: "Home",
    address_type: "",
    address: "Shop p no -32 gol market, nilokheri",
    address_2: "state bank of india",
    instruction: "",
    city: "Karnal",
    state: "Haryana",
    country: "India",
    pin_code: "132117",
    email: "test@test.com",
    phone: "9310723175",
    name: "tEST",
    gstin: "",
    status: 1,
    lat: "29.8979883",
    long: "76.9412601",
    rto_address_id: 66391028,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 43719613,
    pickup_location: "Velmora",
    address_type: null,
    address:
      "House no 1040 near Satkar medical stor wali gali Bhola Road, Shiv Kunj Colony, Rishi Nagar, Meerut, Uttar Pradesh",
    address_2: "",
    city: "Meerut",
    state: "Uttar Pradesh",
    country: "India",
    pin_code: "250005",
    email: "Velmora1@gmail.com",
    phone: "9286804122",
    name: "mohini",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 43719613,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 43388261,
    pickup_location: "warehouse-3",
    address_type: "",
    address: "D-499 3rd floor opposite of square music academy",
    address_2: "Ramphal chowk Dwarka sec 7 Palam extension",
    city: "South West Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110077",
    email: "r.k.enterprisesshb@gmail.com",
    phone: "8287465310",
    name: "Jaya",
    gstin: "",
    status: 1,
    lat: "28.5842915",
    long: "77.0715564",
    rto_address_id: 43388261,
    is_primary_location: 0,
    role: "Warehouse Manager",
  },
  {
    id: 39012930,
    pickup_location: "Mobile In Kaart",
    address_type: null,
    address: "House No 4477/54 Near Tanga Chowk Regharpura Karol Bagh",
    address_2: "",
    city: "Central Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110005",
    email: "digitimehubtraders94@gmail.com",
    phone: "9891892891",
    name: "Mobileinkart",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 39012930,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 34654428,
    pickup_location: "RITA FASHION STORE",
    address_type: null,
    address: "Rita Rani E tower flat no -805 Oxy homez loni bhopura road",
    address_2: "",
    city: "Ghaziabad",
    state: "Uttar Pradesh",
    country: "India",
    pin_code: "201005",
    email: "ritarani834003@gmail.com",
    phone: "9835478605",
    name: "RITA",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 34654428,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 33682516,
    pickup_location: "akki enterprise",
    address_type: null,
    address: "H.No 863 Gali No 2 Swaroop Nagar Delhi 110042",
    address_2: "",
    city: "North West Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110042",
    email: "dhararanva207@gmail.com",
    phone: "9911395337",
    name: "akki enterprise",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 33682516,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 30829974,
    pickup_location: "yogi chok",
    address_type: null,
    address: "347, 3rd floor leonard square yogi chowk varchha Surat, Gujarat, India - 395010",
    address_2: "",
    city: "Surat",
    state: "Gujarat",
    country: "India",
    pin_code: "395010",
    email: "shankaracaretion8866@gmail.com",
    phone: "9428547346",
    name: "rajani bhai",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 30829974,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 27121563,
    pickup_location: "Flowerr Shop",
    address_type: null,
    address: "Flat No 1 Flowers shop, Add lava road, kalimpong",
    address_2: "",
    city: "Darjiling",
    state: "West Bengal",
    country: "India",
    pin_code: "734314",
    email: "bijyatachettri8@gmail.com",
    phone: "8768261653",
    name: "Bishon Singh",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 27121563,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 26397797,
    pickup_location: "FinalTestHub",
    address_type: null,
    address: "House no 123/2 A-2 north divas mansion Parvatiya sant nagar near labour chowk",
    address_2: "",
    city: "South West Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110043",
    email: "test@searchcraft.tech",
    phone: "8756565656",
    name: "Test Kr",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 26397797,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 26397411,
    pickup_location: "TheTestHub",
    address_type: null,
    address: "House No 12, Street Adress, PO Box, Company Name",
    address_2: "",
    city: "South West Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110075",
    email: "test@searchcraft.tech",
    phone: "9867676767",
    name: "Test Kumar",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 26397411,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 23827970,
    pickup_location: "PIYUSH",
    address_type: null,
    address:
      "HOUSE NO. 9, JAY AMBE CO. OP. HOUSING SOCIETY, NEAR SHAKTI NIKETAN MATA JI TEMPLE AND MAKKAI BRIDGE",
    address_2: "",
    city: "Surat",
    state: "Gujarat",
    country: "India",
    pin_code: "395009",
    email: "spireprime@gmail.com",
    phone: "8102770371",
    name: "PIYUSH",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 23827970,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 23802448,
    pickup_location: "AKKI ENTERPRISES",
    address_type: null,
    address: "257, 2nd Floor, FORTUNE THE SHOPPING ISLAND, Near Galaxy circle Pal, Adajan",
    address_2: "",
    city: "Surat",
    state: "Gujarat",
    country: "India",
    pin_code: "395009",
    email: "akshaygonnade2003@gmail.com",
    phone: "9023970617",
    name: "Akshay",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 23802448,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 23257468,
    pickup_location: "TOSIF ENTERPRISE",
    address_type: null,
    address: "KANAIYALAL JAGMOHANDAS DORIYAWALA. H NO. 2 5167",
    address_2: "",
    city: "Surat",
    state: "Gujarat",
    country: "India",
    pin_code: "395002",
    email: "townwatch827@gmail.com",
    phone: "7990147299",
    name: "TOSIF",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 23257468,
    is_primary_location: 0,
    role: null,
  },
  {
    id: 20911167,
    pickup_location: "Mobile In Kart",
    address_type: null,
    address: "House No 4477/54 Near Tanga Chowk Regharpura Karol Bagh",
    address_2: "",
    city: "Central Delhi",
    state: "Delhi",
    country: "India",
    pin_code: "110005",
    email: "care.mobileinkart@gmail.com",
    phone: "9891892891",
    name: "Mobileinkart",
    gstin: null,
    status: 1,
    lat: null,
    long: null,
    rto_address_id: 20911167,
    is_primary_location: 0,
    role: null,
  },
];

const flag = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

/** Shiprocket sends "" for absent optional text; the column wants null. */
const blankToNull = (v: string | null | undefined) => {
  const trimmed = v?.trim();
  return trimmed ? trimmed : null;
};

const toCoord = (v: string | null) => {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function toRow(src: ShiprocketAddress, userId: string): typeof pickupAddresses.$inferInsert {
  return {
    userId,
    nickname: src.pickup_location.trim(),
    contactName: blankToNull(src.name),
    phone: blankToNull(src.phone),
    email: blankToNull(src.email),
    role: blankToNull(src.role),
    landmark: blankToNull(src.instruction),
    addressLine1: blankToNull(src.address),
    addressLine2: blankToNull(src.address_2),
    city: blankToNull(src.city),
    state: blankToNull(src.state),
    country: blankToNull(src.country) ?? "India",
    pincode: src.pin_code,
    gstNumber: blankToNull(src.gstin),
    isPrimary: src.is_primary_location === 1,
    addressType: blankToNull(src.address_type),
    // Every row in the dump points its RTO back at itself, so the return leg is
    // the pickup address and there is no separate rtoAddress to store.
    isSameAsRto: src.rto_address_id === src.id,
    rtoAddress: null,
    latitude: toCoord(src.lat),
    longitude: toCoord(src.long),
    isActive: src.status !== 0,
    updatedAt: new Date(),
  };
}

async function seed() {
  const dryRun = hasFlag("dry-run");
  const email = flag("email");

  if (!email) {
    logger.error(
      `${TAG} --email=<seller> is required. ` +
        `Example: npm run seed:pickup-addresses -- --email=seller@example.com`,
    );
    process.exit(1);
  }

  await connectDB();
  logger.info(`${TAG} Connected${dryRun ? " (DRY RUN — nothing will be written)" : ""}`);

  const seller = await db.query.users.findFirst({ where: eq(users.email, email) });

  if (!seller) {
    logger.error(`${TAG} No user found for --email=${email} — refusing to seed.`);
    await disconnectDB();
    process.exit(1);
  }

  logger.info(`${TAG} Target seller: ${seller.email ?? seller.id}`);

  // Nicknames collide after trimming ("Mobile In Kart" appears twice under
  // different ids); the last one wins so the upsert key stays unique.
  const byNickname = new Map<string, typeof pickupAddresses.$inferInsert>();
  for (const src of SOURCE) byNickname.set(src.pickup_location.trim(), toRow(src, seller.id));
  const rows = [...byNickname.values()];

  const dropped = SOURCE.length - rows.length;
  if (dropped > 0) logger.info(`${TAG} ${dropped} duplicate nickname(s) collapsed`);

  const primaries = rows.filter((r) => r.isPrimary);
  if (primaries.length > 1) {
    logger.error(
      `${TAG} ${primaries.length} addresses marked primary: ${primaries.map((r) => r.nickname).join(", ")}`,
    );
    await disconnectDB();
    process.exit(1);
  }

  logger.info(
    `${TAG} ${rows.length} address(es) to seed — primary: ${primaries[0]?.nickname ?? "none"}`,
  );

  if (dryRun) {
    for (const r of rows) {
      logger.info(`${TAG}   ${r.nickname} — ${r.city}, ${r.state} ${r.pincode} (${r.contactName})`);
    }
    logger.info(`${TAG} Dry run — no changes written.`);
    await disconnectDB();
    return;
  }

  // No unique constraint on (user_id, nickname), so upsert by hand.
  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const existing = await db.query.pickupAddresses.findFirst({
      where: and(eq(pickupAddresses.userId, seller.id), eq(pickupAddresses.nickname, row.nickname!)),
    });

    if (existing) {
      // Keep the local isActive: the lookup matches on nickname regardless of
      // it, so copying the dump's status would silently undo a seller's delete
      // every time this re-runs. Deleting locally is deliberate; the dump is a
      // point-in-time snapshot and shouldn't override it.
      const { userId: _userId, isActive: _isActive, ...changes } = row;
      void _userId;
      void _isActive;
      await db.update(pickupAddresses).set(changes).where(eq(pickupAddresses.id, existing.id));
      if (!existing.isActive) {
        logger.info(`${TAG} "${row.nickname}" is deleted locally — refreshed fields, left deleted`);
      }
      updated++;
    } else {
      await db.insert(pickupAddresses).values(row);
      created++;
    }
  }

  // Any pre-existing primary that isn't ours would leave two primaries behind.
  if (primaries.length === 1) {
    await db
      .update(pickupAddresses)
      .set({ isPrimary: false })
      .where(
        and(
          eq(pickupAddresses.userId, seller.id),
          eq(pickupAddresses.isPrimary, true),
          sql`${pickupAddresses.nickname} <> ${primaries[0].nickname}`,
        ),
      );
  }

  logger.info(`${TAG} Done — ${created} created, ${updated} updated`);
  await disconnectDB();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
