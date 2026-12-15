import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const frontend = "https://admin.example.test";
const secret = "local-smoke-test-secret";
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const { port } = listener.address();
await new Promise((resolve) => listener.close(resolve));

const child = spawn(process.execPath, ["dist/index.mjs"], {
  cwd: new URL("../", import.meta.url),
  env: {
    ...Object.fromEntries(["Path", "PATH", "SystemRoot"].filter((key) => process.env[key])
      .map((key) => [key, process.env[key]])),
    NODE_ENV: "production",
    PORT: String(port),
    CRON_MODE: "external",
    DATABASE_URL: "postgres://smoke@127.0.0.1:1/smoke",
    SESSION_SECRET: secret,
    CORS_ORIGINS: frontend,
    SSE_MAX_AGE_SECONDS: "1",
    R2_ACCOUNT_ID: "local-smoke-test",
    R2_ACCESS_KEY_ID: "local-smoke-test",
    R2_SECRET_ACCESS_KEY: "local-smoke-test",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

const stopped = once(child, "exit");
let logs = "";
for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", (data) => { logs += data; });
}

const api = `http://127.0.0.1:${port}/api`;
const request = (path, headers) => fetch(api + path, {
  headers,
  signal: AbortSignal.timeout(5000),
});

try {
  let health;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && child.exitCode === null) {
    health = await request("/healthz", { Origin: frontend }).catch(() => undefined);
    if (health) break;
    await delay(100);
  }
  assert.equal(health?.status, 200, logs);
  assert.deepEqual(await health.json(), { status: "ok" });
  assert.equal(health.headers.get("access-control-allow-origin"), frontend);
  const rejectedOrigin = await request("/healthz", { Origin: "https://other.example.test" });
  assert.equal(rejectedOrigin.headers.get("access-control-allow-origin"), null);
  await rejectedOrigin.body.cancel();

  const unauthorized = await request("/sync");
  assert.equal(unauthorized.status, 401);
  await unauthorized.body.cancel();
  const privateFile = await request("/uploads/read?key=id-documents/test/front.jpg");
  assert.equal(privateFile.status, 401);
  const upload = (route, payload) => fetch(api + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  const picture = { filename: "profile.jpg", size: 100, contentType: "image/jpeg", type: "profilePhoto" };
  assert.equal((await upload("/uploads/presigned-url", picture)).status, 401);
  assert.equal((await upload("/uploads/registration", { ...picture, type: "document" })).status, 400);
  assert.equal((await upload("/uploads/registration", { ...picture, size: 10485761 })).status, 400);
  const registration = await upload("/uploads/registration", picture);
  assert.equal(registration.status, 200);
  assert.match(registration.headers.get("set-cookie"), /registration_upload=.*HttpOnly.*Secure.*SameSite=Strict/i);
  const signedUpload = await registration.json();
  assert.match(signedUpload.key, /^insiders\/registration\/[a-f0-9]{64}\/profilePhoto\//);
  const signedHeaders = new URL(signedUpload.url).searchParams.get("X-Amz-SignedHeaders")?.split(";");
  assert.ok(signedHeaders?.includes("content-length"));
  assert.ok(signedHeaders?.includes("content-type"));

  const reminders = await fetch(api + "/send-event-reminders", {
    method: "POST",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(reminders.status, 503);
  await reminders.body.cancel();

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ type: "admin", id: 1 })}`;
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  const cookie = { Cookie: `token=${payload}.${signature}`, Origin: frontend };
  const sse = await request("/sync", cookie);
  assert.equal(sse.status, 200);
  assert.match(sse.headers.get("content-type"), /^text\/event-stream/);
  assert.equal(sse.headers.get("x-accel-buffering"), "no");
  assert.match(await sse.text(), /data: connected/);

  if (process.platform !== "win32") {
    const openStream = await request("/sync", cookie);
    assert.equal(openStream.status, 200);
    child.kill("SIGTERM");
    assert.match(await openStream.text(), /data: connected/);
    assert.deepEqual(await stopped, [0, null], logs);
  }
  console.log("Hostinger API smoke checks passed");
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  await stopped;
}
