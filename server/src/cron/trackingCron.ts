import { registerCron } from "./index.js";
import { pollTrackingUpdates } from "../services/trackingPoller.js";
import logger from "../config/logger.js";

const TAG = "[TrackingCron]";

registerCron({
  name: "tracking-poller",
  // Provider webhooks remain the fastest path; this safety poll removes the
  // previous three-hour visibility gap when a webhook is delayed or missing.
  schedule: "*/5 * * * *",
  handler: async () => {
    const result = await pollTrackingUpdates();
    logger.info(
      `${TAG} polled=${result.polled} updated=${result.updated} errors=${result.errors}`,
    );
  },
});
