const { REMINDER_SECRET, REMINDER_API_ORIGIN } = process.env;
if (!REMINDER_SECRET || !REMINDER_API_ORIGIN) {
  throw new Error("REMINDER_SECRET and REMINDER_API_ORIGIN are required");
}

const origin = new URL(REMINDER_API_ORIGIN);
if (origin.protocol !== "https:" || origin.origin !== REMINDER_API_ORIGIN) {
  throw new Error("REMINDER_API_ORIGIN must be an HTTPS origin");
}

const response = await fetch(new URL("/api/send-event-reminders", origin), {
  method: "POST",
  headers: { Authorization: `Bearer ${REMINDER_SECRET}` },
  redirect: "error",
  signal: AbortSignal.timeout(100000),
});
await response.body?.cancel();
if (!response.ok) throw new Error(`Reminders returned HTTP ${response.status}`);
console.log("Reminder endpoint succeeded");
