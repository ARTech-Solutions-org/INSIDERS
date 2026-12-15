import { createHash } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { r2Client, R2_BUCKET_NAME } from "./r2.js";

async function photoHash(key: string) {
  const { Body, ContentType } = await r2Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
  if (!Body) throw new Error("Missing photo");
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of Body as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024) throw new Error("Photo exceeds 10 MB");
    hash.update(chunk);
  }
  if (!size || !ContentType?.startsWith("image/")) throw new Error("Invalid photo");
  return hash.digest("hex");
}

export async function validateUsherPhotos(profileKey: string | null | undefined, additionalKey: string): Promise<string | undefined> {
  try {
    const [profile, additional] = await Promise.all([profileKey ? photoHash(profileKey) : undefined, photoHash(additionalKey)]);
    if (profile === additional) return "The additional photo must be different from your profile photo.";
  } catch {
    return "Could not verify the photos. Upload valid images and try again.";
  }
  return undefined;
}
