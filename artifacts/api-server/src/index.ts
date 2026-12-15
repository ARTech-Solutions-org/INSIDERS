import app from "./app.js";
import { pool } from "@workspace/db";
import { logger } from "./lib/logger.js";
import { processExpiredEvents, startCronJobs } from "./lib/cron.js";
import { sseManager } from "./lib/sse.js";

async function runCompletionJob() {
  try {
    if (!(await processExpiredEvents())) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv.includes("--complete-expired-events")) {
  runCompletionJob().catch((err) => {
    logger.error({ err }, "Event completion job failed");
    process.exitCode = 1;
  });
} else {
  const rawPort = process.env.PORT ?? "3000";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
  }

  const cronMode = process.env.CRON_MODE ?? "internal";
  if (cronMode !== "internal" && cronMode !== "external") {
    throw new Error("CRON_MODE must be internal or external");
  }
  if (cronMode === "external" && (!process.env.SESSION_SECRET || !process.env.CORS_ORIGINS)) {
    throw new Error("External cron mode requires SESSION_SECRET and CORS_ORIGINS");
  }

  // Set only after verifying how many trusted proxies are in front of every request.
  if (process.env.TRUST_PROXY_HOPS) {
    const hops = Number(process.env.TRUST_PROXY_HOPS);
    if (!Number.isSafeInteger(hops) || hops < 1) {
      throw new Error("TRUST_PROXY_HOPS must be a positive integer");
    }
    app.set("trust proxy", hops);
  }

  let stopCron: (() => Promise<void>) | undefined;
  const server = app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    if (cronMode === "internal") stopCron = startCronJobs();
    logger.info({ port, cronMode }, "Server listening");
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;

    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    const stoppedCron = stopCron?.();
    const stoppedServer = new Promise<void>((resolve) => server.close(() => resolve()));
    sseManager.closeAll();
    try {
      await Promise.all([stoppedServer, stoppedCron]);
      await pool.end();
    } finally {
      clearTimeout(deadline);
    }
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      shutdown().catch((err) => {
        logger.error({ err }, "Shutdown failed");
        process.exitCode = 1;
      });
    });
  }
}
