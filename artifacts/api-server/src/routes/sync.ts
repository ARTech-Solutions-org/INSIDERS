import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { sseManager } from "../lib/sse.js";

const router = Router();

router.get("/sync", requireAuth, (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
    "Connection": "keep-alive",
  });
  
  // Initial ping to establish connection
  res.write("data: connected\n\n");
  
  sseManager.addClient(res);

  const maxAgeSeconds = Number(process.env.SSE_MAX_AGE_SECONDS);
  if (Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0) {
    const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 15000);
    const expiration = setTimeout(() => res.end(), maxAgeSeconds * 1000);
    res.once("close", () => {
      clearInterval(heartbeat);
      clearTimeout(expiration);
    });
  }
});

export default router;
