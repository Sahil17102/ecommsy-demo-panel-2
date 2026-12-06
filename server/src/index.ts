import "./boot.js";
import express from "express";
import { createServer } from "http";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { connectDB } from "./config/db.js";
import logger from "./config/logger.js";
import routes from "./routes/index.js";
import docsRouter from "./routes/docs.js";
import { seedAdminUser } from "./seeds/adminUser.js";
import { seedAdminRolePresets } from "./seeds/rolePresets.js";
import { ensureServiceProviders } from "./seeds/serviceProviders.js";
import { ensureCouriers } from "./seeds/couriers.js";
import { ensureB2cZones } from "./seeds/b2cZones.js";
import { ensureDtdcCouriers } from "./seeds/seedDtdcCouriers.js";
import { seedPlans } from "./services/plan.js";
import { startAllCrons } from "./cron/index.js";
import { initRealtime } from "./services/realtime.js";
import "./cron/invoiceCron.js";
import "./cron/trackingCron.js";
import "./cron/bookingCron.js";
import "./cron/stalePickupCron.js";

dotenv.config();

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT ?? 3002;

const morganStream = { write: (msg: string) => logger.http(msg.trimEnd()) };

app.use(helmet());
app.use(morgan(":method :url :status :res[content-length] – :response-time ms", { stream: morganStream }));

const allowedOrigins = [
  process.env.CLIENT_URL,
  process.env.ADMIN_URL,
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:5176",
  "https://searchcraft.tech",
  "https://www.searchcraft.tech",
  "https://app.searchcraft.tech",
  "https://admin.searchcraft.tech",
].filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("CORS not allowed"));
  },
  credentials: true,
}));

app.use(express.json({
  limit: "5mb",
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));
app.use(cookieParser());

// Public API documentation (no auth) — reachable at /api-docs
app.use("/api-docs", docsRouter);

app.use("/api", routes);

async function start() {
  await connectDB();
  await ensureServiceProviders();
  await ensureCouriers();
  await ensureB2cZones();
  await ensureDtdcCouriers();
  await seedAdminUser();
  await seedAdminRolePresets();
  await seedPlans();
  startAllCrons();
  const httpServer = createServer(app);
  initRealtime(httpServer);
  httpServer.listen(PORT, () => {
    logger.info(`Server running at http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  process.stderr.write(`[boot] Failed to start server: ${err?.stack ?? err}\n`);
  logger.error("Failed to start server", err);
  setTimeout(() => process.exit(1), 100);
});
