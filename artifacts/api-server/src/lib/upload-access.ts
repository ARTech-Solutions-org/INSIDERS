import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client, R2_BUCKET_NAME } from "./r2.js";
import type { TokenPayload } from "./auth.js";

const registrationCookie = "registration_upload";
const uploadTypes = ["profilePhoto", "additionalPhoto", "idDocumentFront", "idDocumentBack", "nationalId", "document", "checkinPhoto"] as const;
const registrationTypes = new Set<string>(["profilePhoto", "additionalPhoto", "idDocumentFront", "idDocumentBack"]);
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"]);

export const uploadRequest = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().max(100),
  type: z.enum(uploadTypes),
  size: z.number().int().positive().max(10 * 1024 * 1024),
});

export function allowedUpload(type: string, contentType: string, registration: boolean) {
  return (!registration || registrationTypes.has(type)) &&
    (imageTypes.has(contentType) ||
      (["idDocumentFront", "idDocumentBack", "nationalId", "document"].includes(type) && contentType === "application/pdf"));
}

export function userUploadScope(user: TokenPayload) {
  return `insiders/users/${user.type}/${user.id}/`;
}

export function registrationScope(req: Request, res?: Response) {
  let token: unknown = req.cookies?.[registrationCookie];
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) {
    if (!res) return undefined;
    token = randomBytes(32).toString("hex");
    res.cookie(registrationCookie, token, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict",
      path: "/api", maxAge: 60 * 60 * 1000,
    });
  }
  return `insiders/registration/${createHash("sha256").update(token as string).digest("hex")}/`;
}

export function newUploadKey(scope: string, type: string) {
  return `${scope}${type}/${randomUUID()}`;
}

export function issuedUpload(key: string | null | undefined, scope: string | undefined, types: string[]) {
  if (!key) return true;
  if (!scope || !key.startsWith(scope)) return false;
  const [type, id, extra] = key.slice(scope.length).split("/");
  return extra === undefined && types.includes(type) &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id ?? "");
}

export function isProfilePhotoKey(key: string) {
  return /^profile-photos\/[a-zA-Z0-9._-]+$/.test(key) ||
    /^insiders\/(?:users\/(?:admin|usher)\/[0-9]+|registration\/[a-f0-9]{64})\/profilePhoto\/[a-f0-9-]+$/.test(key);
}

export async function sharedProfilePhoto(key: string | null, fallback: string | null) {
  if (!key) return fallback;
  if (!isProfilePhotoKey(key)) return null;
  return getSignedUrl(r2Client, new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }), { expiresIn: 300 });
}
