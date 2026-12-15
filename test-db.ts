import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Set DATABASE_URL before running this connection check.");
const sql = neon(databaseUrl);
const db = drizzle(sql);

async function test() {
  const start = Date.now();
  try {
    const res = await sql`SELECT 1`;
    console.log("DB connected successfully in", Date.now() - start, "ms");
  } catch (err) {
    console.error("DB connection failed:", err);
  }
}
test();
