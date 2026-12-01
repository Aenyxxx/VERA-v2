import "dotenv/config"; // must stay first: loads apps/api/.env before env.js validates it

import { app } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { startEmailWorker } from "./jobs/emailWorker.js";
import { logger } from "./lib/logger.js";

app.listen(env.PORT, () => {
  logger.info(`VERA API running at http://localhost:${env.PORT}`);
  // Decision 55: the applicant email outbox (only when JOBS_ENABLED=true and SMTP_* are set).
  startEmailWorker({ env, pool, logger });
});
