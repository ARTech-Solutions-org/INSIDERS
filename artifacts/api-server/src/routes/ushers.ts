import { validateUsherPhotos } from "../lib/usher-photos.js";
import { getAgeFromNationalId } from "../lib/national-id.js";
import { issuedUpload, userUploadScope } from "../lib/upload-access.js";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { db, ushersTable, usherDocumentsTable, usherSkillsTable, usherAvailabilityTable, notificationsTable, reliabilityEventsTable, systemSettingsTable, DEFAULT_RATING_CONFIG, eventAssignmentsTable, eventsTable } from "@workspace/db";
import { eq, and, ilike, or, gte, lte, sql, desc, inArray, gt } from "drizzle-orm";
import { DeleteObjectsCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client, R2_BUCKET_NAME } from "../lib/r2.js";
import { requireUsher, requireAdmin, requireSuperAdmin } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { sendPushToUsher } from "../lib/fcm.js";
import { sseManager } from "../lib/sse.js";
import {
  UpdateMyUsherProfileBody,
  UpdateUsherStatusBody,
  ResetUsherPasswordBody,
  AddMyDocumentBody,
  AddMySkillBody,
  SetMyAvailabilityBody,
} from "@workspace/api-zod";

const router = Router();

async function signUsherKey(key: string | null | undefined, fallback: string | null | undefined) {
  if (!key) return fallback ?? null;
  try {
    return await getSignedUrl(r2Client, new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }), { expiresIn: 3600 });
  } catch {
    return fallback ?? null;
  }
}

async function withSignedUsherMedia<T extends {
  profilePhotoKey?: string | null;
  profilePhotoUrl?: string | null;
  nationalIdDocKey?: string | null;
  nationalIdDocUrl?: string | null;
  nationalIdDocBackKey?: string | null;
  nationalIdDocBackUrl?: string | null;
}>(usher: T): Promise<T> {
  const [profilePhotoUrl, nationalIdDocUrl, nationalIdDocBackUrl] = await Promise.all([
    signUsherKey(usher.profilePhotoKey, usher.profilePhotoUrl),
    signUsherKey(usher.nationalIdDocKey, usher.nationalIdDocUrl),
    signUsherKey(usher.nationalIdDocBackKey, usher.nationalIdDocBackUrl),
  ]);
  return { ...usher, profilePhotoUrl, nationalIdDocUrl, nationalIdDocBackUrl };
}

// GET /ushers - admin list
router.get("/ushers", requireAdmin, async (req, res) => {
  const { status, search, page = "1", limit = "20" } = req.query as Record<string, string>;
  const pageNumber = Number(page);
  const pageSize = Number(limit);
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1) {
    res.status(400).json({ error: "Invalid pagination parameters" });
    return;
  }
  const offset = (pageNumber - 1) * pageSize;
  let query = db.select().from(ushersTable).$dynamic();
  const conditions = [];
  if (status) conditions.push(eq(ushersTable.status, status));
  if (search) conditions.push(or(ilike(ushersTable.fullName, `%${search}%`), ilike(ushersTable.email, `%${search}%`), ilike(ushersTable.phone, `%${search}%`))!);
  if (conditions.length) query = query.where(and(...conditions));
  const data = await query.orderBy(ushersTable.id).limit(pageSize).offset(offset);
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(ushersTable).where(and(...conditions));
  res.json({ data: data.map(({ passwordHash: _ph, ...u }) => ({ ...u, age: getAgeFromNationalId(u.nationalIdNumber) })), total: count });
});

// GET /ushers/export - admin export to CSV
router.get("/ushers/export", requireAdmin, async (req, res) => {
  const { status, search } = req.query as Record<string, string>;
  let query = db.select().from(ushersTable).$dynamic();
  
  const conditions = [];
  if (status) conditions.push(eq(ushersTable.status, status));
  if (search) conditions.push(or(ilike(ushersTable.fullName, `%${search}%`), ilike(ushersTable.email, `%${search}%`), ilike(ushersTable.phone, `%${search}%`))!);
  
  if (conditions.length) query = query.where(and(...conditions));
  
  const data = await query;
  
  const header = ["ID", "Name", "Email", "Phone", "National ID", "Status", "Joined"];
  const rows = data.map(u => {
    return [
      u.id,
      `"${(u.fullName || '').replace(/"/g, '""')}"`,
      `"${(u.email || '').replace(/"/g, '""')}"`,
      `"${(u.phone || '').replace(/"/g, '""')}"`,
      `"${(u.nationalIdNumber || '').replace(/"/g, '""')}"`,
      u.status || 'pending',
      new Date(u.createdAt).toISOString().split('T')[0]
    ].join(",");
  });

  const csv = [header.join(","), ...rows].join("\n");
  
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ushers.csv"');
  res.send('\uFEFF' + csv); // Add BOM for Excel UTF-8 support
});

// GET /ushers/me
router.get("/ushers/me", requireUsher, async (req, res) => {
  const [usher] = await db.select().from(ushersTable).where(eq(ushersTable.id, req.user!.id));
  if (!usher) { res.status(404).json({ error: "Not found" }); return; }
  const { passwordHash: _ph, ...safe } = usher;
  res.json(await withSignedUsherMedia(safe));
});

// PATCH /ushers/me
router.patch("/ushers/me", requireUsher, async (req, res) => {
  const parsed = UpdateMyUsherProfileBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const scope = userUploadScope(req.user!);
  if (!issuedUpload(parsed.data.nationalIdDocKey, scope, ["nationalId", "idDocumentFront"]) ||
      !issuedUpload(parsed.data.nationalIdDocBackKey, scope, ["idDocumentBack"]) ||
      !issuedUpload(parsed.data.profilePhotoKey, scope, ["profilePhoto"]) ||
      !issuedUpload(parsed.data.additionalPhotoKey, scope, ["additionalPhoto"])) {
    res.status(400).json({ error: "Invalid uploaded file reference" });
    return;
  }
  const isUpdatingId = parsed.data.nationalIdDocKey !== undefined || parsed.data.nationalIdDocBackKey !== undefined;
  if (isUpdatingId) {
    const [currentUser] = await db.select().from(ushersTable).where(eq(ushersTable.id, req.user!.id));
    if (currentUser.nationalIdDocKey && currentUser.nationalIdExpiryDate) {
      const expiryDate = new Date(currentUser.nationalIdExpiryDate);
      const now = new Date();
      
      const isExpired = now.getTime() > expiryDate.getTime();
      const isSameMonth = now.getFullYear() === expiryDate.getFullYear() && now.getMonth() === expiryDate.getMonth();
      
      if (!isExpired && !isSameMonth) {
        res.status(403).json({ error: "National ID can only be replaced during the month of its expiration." });
        return;
      }
    }
  }

  const changingPhotos = parsed.data.additionalPhotoKey !== undefined || parsed.data.profilePhotoKey !== undefined;
  const [photoOwner] = changingPhotos
    ? await db.select().from(ushersTable).where(eq(ushersTable.id, req.user!.id))
    : [];
  const additionalKey = parsed.data.additionalPhotoKey ?? photoOwner?.additionalPhotoKey;
  if (changingPhotos && additionalKey) {
    const photoError = await validateUsherPhotos(parsed.data.profilePhotoKey ?? photoOwner?.profilePhotoKey, additionalKey);
    if (photoError) { res.status(400).json({ error: photoError }); return; }
  }
  const updateData: any = { ...parsed.data, version: sql`${ushersTable.version} + 1` };
  if (updateData.nationalIdExpiryDate instanceof Date) {
    updateData.nationalIdExpiryDate = updateData.nationalIdExpiryDate.toISOString().split('T')[0];
  }

  const owner = eq(ushersTable.id, req.user!.id);
  const [usher] = await db.update(ushersTable).set(updateData)
    .where(photoOwner ? and(owner, eq(ushersTable.version, photoOwner.version)) : owner).returning();
  if (!usher) { res.status(409).json({ error: "Your profile changed. Refresh and try again." }); return; }
  const { passwordHash: _ph, ...safe } = usher;
  sseManager.broadcast("USHER_UPDATED", { id: usher.id });
  res.json(await withSignedUsherMedia(safe));
});

// GET /ushers/:id - admin
router.get("/ushers/:id", requireAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  const [usher] = await db.select().from(ushersTable).where(eq(ushersTable.id, usherId));
  if (!usher) { res.status(404).json({ error: "Not found" }); return; }
  const { passwordHash: _ph, ...safe } = usher;
  res.json({ ...safe, age: getAgeFromNationalId(safe.nationalIdNumber) });
});

// PATCH /ushers/:id - admin
router.patch("/ushers/:id", requireAdmin, async (req, res) => {
  // Use the generated body, though we only really need ID docs for now.
  const { UpdateUsherBody } = await import("@workspace/api-zod");
  const parsed = UpdateUsherBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const usherId = parseInt(req.params.id as string, 10);

  const [existing] = await db.select().from(ushersTable).where(eq(ushersTable.id, usherId));
  if (!existing) { res.status(404).json({ error: "Not found" }); return; }

  const { additionalPhotoKey: _additionalPhotoKey, ...adminUpdates } = parsed.data;
  const updateData: any = { ...adminUpdates };
  if (updateData.nationalIdExpiryDate instanceof Date) {
    updateData.nationalIdExpiryDate = updateData.nationalIdExpiryDate.toISOString().split('T')[0];
  }

  const [updated] = await db.update(ushersTable)
    .set(updateData)
    .where(eq(ushersTable.id, usherId))
    .returning();
  
  const { passwordHash: _ph, ...safe } = updated;
  res.json(safe);
});

// DELETE /ushers/:id - super_admin only (permanently deletes usher, cascades DB relations, cleans R2 files)
router.delete("/ushers/:id", requireSuperAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  if (isNaN(usherId)) {
    res.status(400).json({ error: "Invalid usher ID" });
    return;
  }

  const [existing] = await db.select().from(ushersTable).where(eq(ushersTable.id, usherId));
  if (!existing) {
    res.status(404).json({ error: "Usher not found" });
    return;
  }

  const [docs, assignments] = await Promise.all([
    db.select({ fileKey: usherDocumentsTable.fileKey }).from(usherDocumentsTable).where(eq(usherDocumentsTable.usherId, usherId)),
    db.select({ checkinPhotoKey: eventAssignmentsTable.checkinPhotoKey }).from(eventAssignmentsTable).where(eq(eventAssignmentsTable.usherId, usherId)),
  ]);

  const keysToDelete = Array.from(
    new Set(
      [
        existing.profilePhotoKey,
        existing.additionalPhotoKey,
        existing.nationalIdDocKey,
        existing.nationalIdDocBackKey,
        ...docs.map((d) => d.fileKey),
        ...assignments.map((a) => a.checkinPhotoKey),
      ].filter((k): k is string => Boolean(k)),
    ),
  );

  await db.transaction(async (tx) => {
    await tx
      .delete(notificationsTable)
      .where(and(eq(notificationsTable.recipientType, "usher"), eq(notificationsTable.recipientId, usherId)));
    await tx.delete(ushersTable).where(eq(ushersTable.id, usherId));
    await audit(
      req.user!.id,
      "DELETE_USHER",
      "ushers",
      usherId,
      `Deleted usher ${existing.fullName} (${existing.email})`,
    );
  });

  if (keysToDelete.length > 0) {
    try {
      for (let i = 0; i < keysToDelete.length; i += 1000) {
        const batch = keysToDelete.slice(i, i + 1000);
        await r2Client.send(
          new DeleteObjectsCommand({
            Bucket: R2_BUCKET_NAME,
            Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
          }),
        );
      }
    } catch (err) {
      console.error("[Delete Usher R2 Cleanup Error]", err);
    }
  }

  sseManager.broadcast("USHER_UPDATED", { id: usherId });
  res.status(204).send();
});

// PATCH /ushers/:id/status - admin (approve+decline=any admin; suspend=super_admin only)
router.patch("/ushers/:id/status", requireAdmin, async (req, res) => {
  const parsed = UpdateUsherStatusBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const usherId = parseInt(req.params.id as string, 10);

  // Suspend (set back to pending or suspended) is a super_admin-only action
  if (parsed.data.status === "pending" || parsed.data.status === "suspended") {
    const { adminsTable: adminsTbl } = await import("@workspace/db");
    const { eq: eqFn } = await import("drizzle-orm");
    const [caller] = await db.select({ role: adminsTbl.role }).from(adminsTbl).where(eqFn(adminsTbl.id, req.user!.id));
    if (!caller || caller.role !== "super_admin") {
      res.status(403).json({ error: "Forbidden: only Super Admin can suspend ushers" });
      return;
    }
  }
  try {
    const usher = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(ushersTable).where(eq(ushersTable.id, usherId));
      if (!existing) throw new Error("Not found");
      
      if ((parsed.data as any).version !== undefined && existing.version !== (parsed.data as any).version) {
        throw new Error("Conflict");
      }

      const newVersion = existing.version + 1;
      const suspendedUntilValue = parsed.data.status === 'suspended'
        ? (parsed.data.suspendedUntil ? new Date(parsed.data.suspendedUntil) : null)
        : null; // clear when unsuspending
      const [updated] = await tx.update(ushersTable)
        .set({ status: parsed.data.status, suspendedUntil: suspendedUntilValue, version: newVersion })
        .where(and(eq(ushersTable.id, usherId), eq(ushersTable.version, existing.version)))
        .returning();
      
      if (!updated) throw new Error("Conflict");
      await audit(req.user!.id, "UPDATE_STATUS", "ushers", updated.id, `status=${parsed.data.status}`);
      return updated;
    });

    sseManager.broadcast("USHER_UPDATED", { id: usher.id });

    if (parsed.data.status === 'active') {
      const title = "Account Approved!";
      const body = "Congratulations, your usher account has been approved.";
      await db.insert(notificationsTable).values({
        recipientType: "usher",
        recipientId: usher.id,
        type: "status_update",
        message: body,
      });
      await sendPushToUsher(usher.id, { title, body, data: { url: "/profile" } });
    } else if (parsed.data.status === 'declined') {
      const title = "Account Declined";
      const body = "We're sorry, but your usher account application has been declined.";
      await db.insert(notificationsTable).values({
        recipientType: "usher",
        recipientId: usher.id,
        type: "status_update",
        message: body,
      });
      await sendPushToUsher(usher.id, { title, body });
    } else if (parsed.data.status === 'suspended') {
      // Find and cancel future assignments
      const futureAssignments = await db.select({ id: eventAssignmentsTable.id })
        .from(eventAssignmentsTable)
        .innerJoin(eventsTable, eq(eventAssignmentsTable.eventId, eventsTable.id))
        .where(
          and(
            eq(eventAssignmentsTable.usherId, usher.id),
            inArray(eventAssignmentsTable.status, ["assigned", "accepted"]),
            gt(eventsTable.startTime, new Date())
          )
        );

      if (futureAssignments.length > 0) {
        const ids = futureAssignments.map(a => a.id);
        await db.update(eventAssignmentsTable).set({ status: "cancelled" }).where(inArray(eventAssignmentsTable.id, ids));
      }

      const title = "Account Suspended";
      const body = "Your account has been suspended by an administrator. All your upcoming assignments have been cancelled.";
      await db.insert(notificationsTable).values({
        recipientType: "usher",
        recipientId: usher.id,
        type: "status_update",
        message: body,
      });
      await sendPushToUsher(usher.id, { title, body }).catch(() => {});
    }

    const { passwordHash: _ph, ...safe } = usher;
    res.json(safe);
  } catch (err: any) {
    if (err.message === "Not found") res.status(404).json({ error: "Not found" });
    else if (err.message === "Conflict") res.status(409).json({ error: "This record was just changed by someone else, please refresh" });
    else res.status(500).json({ error: "Internal server error" });
  }
});

// POST /ushers/:id/reset-password - admin
router.post("/ushers/:id/reset-password", requireAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  if (!Number.isSafeInteger(usherId) || usherId < 1) {
    res.status(400).json({ error: "Invalid usher ID" });
    return;
  }

  const parsed = ResetUsherPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Password must be between 8 and 128 characters.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const [existing] = await db
    .select({ id: ushersTable.id, fullName: ushersTable.fullName, email: ushersTable.email })
    .from(ushersTable)
    .where(eq(ushersTable.id, usherId));

  if (!existing) {
    res.status(404).json({ error: "Usher not found" });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);

  await db
    .update(ushersTable)
    .set({ passwordHash, version: sql`${ushersTable.version} + 1` })
    .where(eq(ushersTable.id, usherId));

  await audit(
    req,
    "RESET_USHER_PASSWORD",
    "ushers",
    existing.id,
    { message: `Reset password for usher ${existing.fullName} (${existing.email})` },
    existing.fullName,
  );

  res.json({ success: true, message: "Password reset successfully" });
});

// GET /ushers/me/documents
router.get("/ushers/me/documents", requireUsher, async (req, res) => {
  const docs = await db.select().from(usherDocumentsTable).where(eq(usherDocumentsTable.usherId, req.user!.id));
  res.json(docs);
});

// POST /ushers/me/documents
router.post("/ushers/me/documents", requireUsher, async (req, res) => {
  const parsed = AddMyDocumentBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!issuedUpload(parsed.data.fileKey, userUploadScope(req.user!), ["document"])) {
    res.status(400).json({ error: "Invalid uploaded file reference" });
    return;
  }
  const [doc] = await db.insert(usherDocumentsTable).values({ ...parsed.data, usherId: req.user!.id, status: "pending" }).returning();
  res.status(201).json(doc);
});

// GET /ushers/:id/documents - admin
router.get("/ushers/:id/documents", requireAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  const docs = await db.select().from(usherDocumentsTable).where(eq(usherDocumentsTable.usherId, usherId));
  res.json(docs);
});

// GET /ushers/me/skills
router.get("/ushers/me/skills", requireUsher, async (req, res) => {
  const skills = await db.select().from(usherSkillsTable).where(eq(usherSkillsTable.usherId, req.user!.id));
  res.json(skills);
});

// POST /ushers/me/skills
router.post("/ushers/me/skills", requireUsher, async (req, res) => {
  const parsed = AddMySkillBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const [skill] = await db.insert(usherSkillsTable).values({ ...parsed.data, usherId: req.user!.id }).returning();
  res.status(201).json(skill);
});

// DELETE /ushers/me/skills/:skillId
router.delete("/ushers/me/skills/:skillId", requireUsher, async (req, res) => {
  const skillId = parseInt(req.params.skillId as string, 10);
  await db.delete(usherSkillsTable).where(and(eq(usherSkillsTable.id, skillId), eq(usherSkillsTable.usherId, req.user!.id)));
  res.status(204).send();
});

// GET /ushers/me/availability
router.get("/ushers/me/availability", requireUsher, async (req, res) => {
  const { from, to } = req.query as Record<string, string>;
  let query = db.select().from(usherAvailabilityTable).where(eq(usherAvailabilityTable.usherId, req.user!.id)).$dynamic();
  if (from) query = query.where(and(eq(usherAvailabilityTable.usherId, req.user!.id), gte(usherAvailabilityTable.date, from)));
  if (to) query = query.where(and(eq(usherAvailabilityTable.usherId, req.user!.id), lte(usherAvailabilityTable.date, to)));
  res.json(await query);
});

// POST /ushers/me/availability
router.post("/ushers/me/availability", requireUsher, async (req, res) => {
  const parsed = SetMyAvailabilityBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const dateStr = typeof parsed.data.date === "string" ? parsed.data.date : new Date(parsed.data.date).toISOString().split("T")[0];
  
  const existing = await db.select().from(usherAvailabilityTable).where(
    and(
      eq(usherAvailabilityTable.usherId, req.user!.id),
      eq(usherAvailabilityTable.date, dateStr)
    )
  );

  const overlaps = existing.some(av => 
    parsed.data.startTime < av.endTime && av.startTime < parsed.data.endTime
  );

  if (overlaps) {
    res.status(400).json({ error: { formErrors: ["Time slot overlaps with existing unavailability"], fieldErrors: {} } });
    return;
  }

  const [av] = await db.insert(usherAvailabilityTable).values({ 
    usherId: req.user!.id, 
    date: dateStr, 
    startTime: parsed.data.startTime, 
    endTime: parsed.data.endTime 
  }).returning();
  res.json(av);
});

// DELETE /ushers/me/availability/:id
router.delete("/ushers/me/availability/:id", requireUsher, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const existing = await db.select().from(usherAvailabilityTable).where(and(eq(usherAvailabilityTable.id, id), eq(usherAvailabilityTable.usherId, req.user!.id)));
  if (!existing.length) { res.status(404).json({ error: "Not found" }); return; }
  await db.delete(usherAvailabilityTable).where(eq(usherAvailabilityTable.id, id));
  res.json({ success: true });
});

// PATCH /ushers/:id/documents/:docId/status
router.patch("/ushers/:id/documents/:docId/status", requireAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  const docId = parseInt(req.params.docId as string, 10);
  const { status } = req.body;
  
  if (isNaN(usherId) || isNaN(docId)) { res.status(400).json({ error: "Invalid IDs" }); return; }
  if (!["pending", "approved", "rejected"].includes(status)) { res.status(400).json({ error: "Invalid status" }); return; }

  const existing = await db.select().from(usherDocumentsTable).where(and(eq(usherDocumentsTable.id, docId), eq(usherDocumentsTable.usherId, usherId)));
  if (!existing.length) { res.status(404).json({ error: "Not found" }); return; }

  const [updated] = await db.update(usherDocumentsTable).set({ status }).where(eq(usherDocumentsTable.id, docId)).returning();
  
  audit(req.user!.id, "UPDATE_DOCUMENT_STATUS", "usher_documents", docId, `Admin updated document ${docId} status to ${status} from IP ${req.ip}`);
  res.json(updated);
});

// GET /ushers/:id/reliability-events — admin only
router.get("/ushers/:id/reliability-events", requireAdmin, async (req, res) => {
  const usherId = parseInt(req.params.id as string, 10);
  const [cfgRow] = await db.select().from(systemSettingsTable).where(eq(systemSettingsTable.key, "ratingConfig"));
  const cfg = (cfgRow?.value ?? DEFAULT_RATING_CONFIG) as typeof DEFAULT_RATING_CONFIG;
  const windowStart = new Date();
  windowStart.setDate(windowStart.getDate() - cfg.reliabilityWindowDays);

  const events = await db
    .select()
    .from(reliabilityEventsTable)
    .where(and(
      eq(reliabilityEventsTable.usherId, usherId),
      gte(reliabilityEventsTable.occurredAt, windowStart)
    ))
    .orderBy(desc(reliabilityEventsTable.occurredAt));

  const flagThreshold = cfg.reliabilityFlagThreshold;
  const isFlagged = events.length >= flagThreshold;

  res.json({ events, isFlagged, flagThreshold, windowDays: cfg.reliabilityWindowDays });
});

export default router;
