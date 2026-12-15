import jwt from "jsonwebtoken";

const configuredSecret = process.env.SESSION_SECRET;
if (process.env.NODE_ENV === "production" && (!configuredSecret || configuredSecret === "artech-dev-secret")) {
  throw new Error("A non-default SESSION_SECRET is required");
}
const SECRET = configuredSecret || "artech-dev-secret";

export interface TokenPayload {
  type: "usher" | "admin";
  id: number;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, SECRET, { expiresIn: "30d" });
}

export function verifyToken(token: string): TokenPayload {
  const payload = jwt.verify(token, SECRET, { algorithms: ["HS256"] });
  if (typeof payload === "string" || (payload.type !== "usher" && payload.type !== "admin") ||
      !Number.isSafeInteger(payload.id) || payload.id <= 0) {
    throw new Error("Invalid session payload");
  }
  return { type: payload.type, id: payload.id };
}
