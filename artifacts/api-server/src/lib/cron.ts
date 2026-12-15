import { db, eventsTable } from "@workspace/db";
import { and, lt, ne } from "drizzle-orm";
import { logger } from "./logger.js";
import { processEventCompletion } from "./event-processor.js";

export function startCronJobs() {
  logger.info("Starting background cron jobs");
  let running: Promise<void> | undefined;

  const timer = setInterval(() => {
    if (running) return;
    running = processExpiredEvents()
      .then(() => undefined)
      .catch((err) => logger.error({ err }, "Event completion job failed"))
      .finally(() => { running = undefined; });
  }, 5 * 60 * 1000);

  return async () => {
    clearInterval(timer);
    await running;
  };
}

export async function processExpiredEvents(): Promise<boolean> {
  const cutoff = new Date();
  const expiredEvents = await db.select({ id: eventsTable.id })
    .from(eventsTable)
    .where(and(
      lt(eventsTable.endTime, cutoff),
      ne(eventsTable.status, "completed"),
      ne(eventsTable.status, "cancelled"),
    ))
    .orderBy(eventsTable.id);

  let succeeded = true;
  for (const event of expiredEvents) {
    try {
      await processEventCompletion(event.id, cutoff);
    } catch (err) {
      succeeded = false;
      logger.error({ err, eventId: event.id }, "Failed to auto-complete event");
    }
  }
  return succeeded;
}
