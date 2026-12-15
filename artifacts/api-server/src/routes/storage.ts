import { Router } from "express";
import { z } from "zod";
import { ListObjectsV2Command, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { db, ushersTable, usherDocumentsTable, eventAssignmentsTable } from "@workspace/db";
import { isNotNull } from "drizzle-orm";
import { r2Client, R2_BUCKET_NAME } from "../lib/r2.js";
import { requireSuperAdmin } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";

const router = Router();

const CLEANUP_CATEGORIES = ["checkin_photos", "abandoned_registrations", "orphaned_files"] as const;
type CleanupCategory = (typeof CLEANUP_CATEGORIES)[number];

const R2_FREE_TIER_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

const storagePreviewSchema = z.object({
  categories: z.array(z.enum(CLEANUP_CATEGORIES)).default(["checkin_photos", "abandoned_registrations"]),
  cutoffMode: z.enum(["days", "date", "all"]).default("days"),
  olderThanDays: z.coerce.number().int().min(1).max(3650).optional().default(30),
  beforeDate: z.string().optional(),
});

const storageCleanupSchema = storagePreviewSchema.extend({
  categories: z.array(z.enum(CLEANUP_CATEGORIES)).min(1, "Select at least one category to clean"),
});

interface ScannedObject {
  key: string;
  size: number;
  lastModified: Date;
  category: "protected" | CleanupCategory;
}

function resolveCutoffDate(
  cutoffMode: "days" | "date" | "all",
  olderThanDays?: number,
  beforeDate?: string,
): { cutoff: Date | null; error?: string } {
  if (cutoffMode === "all") {
    return { cutoff: null };
  }
  if (cutoffMode === "days") {
    const days = olderThanDays ?? 30;
    return { cutoff: new Date(Date.now() - days * 86_400_000) };
  }
  if (!beforeDate || !/^\d{4}-\d{2}-\d{2}$/.test(beforeDate)) {
    return { cutoff: null, error: "Please select a valid cutoff date (YYYY-MM-DD)" };
  }
  const parsed = new Date(`${beforeDate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { cutoff: null, error: "Invalid cutoff date" };
  }
  return { cutoff: parsed };
}

async function scanR2Storage() {
  // 1. Read active keys from DB (read-only). Nothing in DB is ever modified or deleted.
  const [usherRows, docRows, assignmentRows] = await Promise.all([
    db
      .select({
        profilePhotoKey: ushersTable.profilePhotoKey,
        nationalIdDocKey: ushersTable.nationalIdDocKey,
        nationalIdDocBackKey: ushersTable.nationalIdDocBackKey,
      })
      .from(ushersTable),
    db.select({ fileKey: usherDocumentsTable.fileKey }).from(usherDocumentsTable),
    db
      .select({ checkinPhotoKey: eventAssignmentsTable.checkinPhotoKey })
      .from(eventAssignmentsTable)
      .where(isNotNull(eventAssignmentsTable.checkinPhotoKey)),
  ]);

  // Protected keys: usher profile photos, national IDs (front & back), and uploaded usher documents.
  const protectedKeys = new Set<string>();
  for (const row of usherRows) {
    if (row.profilePhotoKey) protectedKeys.add(row.profilePhotoKey);
    if (row.nationalIdDocKey) protectedKeys.add(row.nationalIdDocKey);
    if (row.nationalIdDocBackKey) protectedKeys.add(row.nationalIdDocBackKey);
  }
  for (const row of docRows) {
    if (row.fileKey) protectedKeys.add(row.fileKey);
  }

  const checkinKeys = new Set<string>();
  for (const row of assignmentRows) {
    if (row.checkinPhotoKey) checkinKeys.add(row.checkinPhotoKey);
  }

  // 2. Paginate through all objects in the R2 bucket.
  const objects: ScannedObject[] = [];
  let continuationToken: string | undefined;

  do {
    const response = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET_NAME,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );

    for (const item of response.Contents ?? []) {
      if (!item.Key) continue;
      const key = item.Key;
      const size = item.Size ?? 0;
      const lastModified = item.LastModified ?? new Date(0);

      let category: ScannedObject["category"];
      if (protectedKeys.has(key)) {
        category = "protected";
      } else if (checkinKeys.has(key) || key.includes("/checkinPhoto/")) {
        category = "checkin_photos";
      } else if (key.startsWith("insiders/registration/")) {
        category = "abandoned_registrations";
      } else {
        category = "orphaned_files";
      }

      objects.push({ key, size, lastModified, category });
    }

    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (continuationToken);

  return { objects, protectedKeys };
}

function buildSummary(
  objects: ScannedObject[],
  selectedCategories: CleanupCategory[],
  cutoff: Date | null,
) {
  const selectedSet = new Set<CleanupCategory>(selectedCategories);
  let totalBytes = 0;
  const protectedStats = { count: 0, bytes: 0 };

  const categoryStats: Record<
    CleanupCategory,
    { totalCount: number; totalBytes: number; matchingCount: number; matchingBytes: number }
  > = {
    checkin_photos: { totalCount: 0, totalBytes: 0, matchingCount: 0, matchingBytes: 0 },
    abandoned_registrations: { totalCount: 0, totalBytes: 0, matchingCount: 0, matchingBytes: 0 },
    orphaned_files: { totalCount: 0, totalBytes: 0, matchingCount: 0, matchingBytes: 0 },
  };

  const matchingObjects: ScannedObject[] = [];

  for (const obj of objects) {
    totalBytes += obj.size;
    if (obj.category === "protected") {
      protectedStats.count += 1;
      protectedStats.bytes += obj.size;
      continue;
    }

    const stats = categoryStats[obj.category];
    stats.totalCount += 1;
    stats.totalBytes += obj.size;

    const matchesCutoff = cutoff === null || obj.lastModified.getTime() < cutoff.getTime();
    if (matchesCutoff) {
      stats.matchingCount += 1;
      stats.matchingBytes += obj.size;
      if (selectedSet.has(obj.category)) {
        matchingObjects.push(obj);
      }
    }
  }

  const matchingTotalBytes = matchingObjects.reduce((sum, item) => sum + item.size, 0);

  return {
    bucketName: R2_BUCKET_NAME,
    freeTierLimitBytes: R2_FREE_TIER_BYTES,
    totalObjects: objects.length,
    totalBytes,
    protectedStats,
    categoryStats,
    matchingTotalCount: matchingObjects.length,
    matchingTotalBytes,
    cutoffIso: cutoff ? cutoff.toISOString() : null,
    matchingObjects,
  };
}

// POST /admin/storage/preview — super_admin only
router.post("/admin/storage/preview", requireSuperAdmin, async (req, res) => {
  const parsed = storagePreviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { categories, cutoffMode, olderThanDays, beforeDate } = parsed.data;
  const { cutoff, error } = resolveCutoffDate(cutoffMode, olderThanDays, beforeDate);
  if (error) {
    res.status(400).json({ error });
    return;
  }

  try {
    const { objects } = await scanR2Storage();
    const { matchingObjects: _omit, ...summary } = buildSummary(objects, categories, cutoff);
    res.json(summary);
  } catch (err: any) {
    console.error("[Storage Preview Error]", err);
    res.status(500).json({ error: "Failed to scan R2 storage bucket" });
  }
});

// POST /admin/storage/cleanup — super_admin only (deletes ONLY from R2, never from DB)
router.post("/admin/storage/cleanup", requireSuperAdmin, async (req, res) => {
  const parsed = storageCleanupSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { categories, cutoffMode, olderThanDays, beforeDate } = parsed.data;
  const { cutoff, error } = resolveCutoffDate(cutoffMode, olderThanDays, beforeDate);
  if (error) {
    res.status(400).json({ error });
    return;
  }

  try {
    const { objects, protectedKeys } = await scanR2Storage();
    const summary = buildSummary(objects, categories, cutoff);

    // Final hard guard: never delete any protected key even if something unexpected matched
    const targets = summary.matchingObjects.filter(
      (obj) => obj.category !== "protected" && !protectedKeys.has(obj.key),
    );

    if (targets.length === 0) {
      res.json({
        deletedCount: 0,
        freedBytes: 0,
        failedCount: 0,
        remainingObjects: summary.totalObjects,
        remainingBytes: summary.totalBytes,
      });
      return;
    }

    const sizeByKey = new Map(targets.map((t) => [t.key, t.size]));
    let deletedCount = 0;
    let freedBytes = 0;
    let failedCount = 0;

    // Delete in S3/R2 batches of 1000
    for (let i = 0; i < targets.length; i += 1000) {
      const batch = targets.slice(i, i + 1000);
      const delRes = await r2Client.send(
        new DeleteObjectsCommand({
          Bucket: R2_BUCKET_NAME,
          Delete: {
            Objects: batch.map((item) => ({ Key: item.key })),
            Quiet: false,
          },
        }),
      );

      for (const deleted of delRes.Deleted ?? []) {
        deletedCount += 1;
        if (deleted.Key) {
          freedBytes += sizeByKey.get(deleted.Key) ?? 0;
        }
      }
      failedCount += delRes.Errors?.length ?? 0;
    }

    const cutoffLabel =
      cutoffMode === "all"
        ? "all_time"
        : cutoffMode === "days"
          ? `older_than_${olderThanDays}d`
          : `before_${beforeDate}`;

    await audit(
      req.user!.id,
      "STORAGE_CLEANUP",
      "storage",
      0,
      `Deleted ${deletedCount} R2 objects (${freedBytes} bytes). Categories: ${categories.join(", ")}. Cutoff: ${cutoffLabel}. DB untouched.`,
    );

    res.json({
      deletedCount,
      freedBytes,
      failedCount,
      remainingObjects: Math.max(0, summary.totalObjects - deletedCount),
      remainingBytes: Math.max(0, summary.totalBytes - freedBytes),
    });
  } catch (err: any) {
    console.error("[Storage Cleanup Error]", err);
    res.status(500).json({ error: "Failed to clean up R2 storage" });
  }
});

export default router;
