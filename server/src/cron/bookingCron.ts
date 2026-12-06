import { registerCron } from "./index.js";
import { processBookingQueue } from "../services/bookingQueue.js";
import logger from "../config/logger.js";

const TAG = "[BookingCron]";

// Drain the async booking queue frequently so queued drafts turn into booked
// shipments within a minute or two. Each tick is bounded (see BATCH_SIZE), so a
// large backlog simply drains over several ticks.
registerCron({
  name: "booking-queue",
  schedule: "*/15 * * * * *", // every 15 seconds
  handler: async () => {
    const result = await processBookingQueue();
    if (result.claimed > 0) {
      logger.info(
        `${TAG} claimed=${result.claimed} booked=${result.booked} retried=${result.retried} failed=${result.failed}`,
      );
    }
  },
});
