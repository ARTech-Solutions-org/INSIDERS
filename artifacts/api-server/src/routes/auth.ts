import { Router, type Request, type Response } from "express";
import { validateUsherPhotos } from "../lib/usher-photos.js";
import bcrypt from "bcryptjs";
import { db, ushersTable, adminsTable, usherDocumentsTable, eventAssignmentsTable } from "@workspace/db";
import { and, eq, or } from "drizzle-orm";
import { signToken, verifyToken } from "../lib/auth.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { r2Client, R2_BUCKET_NAME } from "../lib/r2.js";
import { PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { allowedUpload, isProfilePhotoKey, issuedUpload, newUploadKey, registrationScope, uploadRequest, userUploadScope } from "../lib/upload-access.js";
import {
  RegisterUsherBody,
  LoginUsherBody,
  LoginAdminBody,
} from "@workspace/api-zod";
import rateLimit from "express-rate-limit";

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Limit each IP to 10 login requests per `window`
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts, please try again after 15 minutes" },
});

const router = Router();

const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many registration attempts. Please try again in 15 minutes." },
});

const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
};

function setAuthCookie(res: Response, token: string) {
  res.cookie("token", token, {
    ...AUTH_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 1 week
  });
}

async function issueUpload(req: Request, res: Response, registration: boolean) {
  const parsed = uploadRequest.safeParse(req.body);
  if (!parsed.success || !allowedUpload(parsed.data.type, parsed.data.contentType, registration)) {
    res.status(400).json({ error: "Invalid upload type, file format, or size" });
    return;
  }
  const { type, size, contentType } = parsed.data;
  const scope = registration ? registrationScope(req, res)! : userUploadScope(req.user!);
  const key = newUploadKey(scope, type);
  const command = new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, ContentType: contentType, ContentLength: size });
  const url = await getSignedUrl(r2Client, command, {
    expiresIn: 300,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
  res.set("Cache-Control", "private, no-store").json({ url, key });
}

router.post("/uploads/presigned-url", requireAuth, uploadLimiter, (req, res) => issueUpload(req, res, false));
router.post("/uploads/registration", uploadLimiter, (req, res) => issueUpload(req, res, true));

router.get("/uploads/read", requireAuth, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const key = req.query.key;
  if (typeof key !== "string" || key.length > 1024 || !/^(uploads|profile-photos|id-documents|insiders)\/[a-zA-Z0-9._/-]+$/.test(key) ||
      key.split("/").some(segment => !segment || segment === "." || segment === "..")) {
    res.status(400).json({ error: "Invalid file key" });
    return;
  }

  const user = req.user!;
  if (user.type === "usher") {
    const [owner] = await db.select({ id: ushersTable.id }).from(ushersTable)
      .where(and(eq(ushersTable.id, user.id), or(
        eq(ushersTable.nationalIdDocKey, key),
        eq(ushersTable.nationalIdDocBackKey, key),
        eq(ushersTable.profilePhotoKey, key),
        eq(ushersTable.additionalPhotoKey, key),
      ))).limit(1);
    const [document] = owner ? [] : await db.select({ id: usherDocumentsTable.id }).from(usherDocumentsTable)
      .where(and(eq(usherDocumentsTable.usherId, user.id), eq(usherDocumentsTable.fileKey, key))).limit(1);
    const [selfie] = owner || document ? [] : await db.select({ id: eventAssignmentsTable.id }).from(eventAssignmentsTable)
      .where(and(eq(eventAssignmentsTable.usherId, user.id), eq(eventAssignmentsTable.checkinPhotoKey, key))).limit(1);
    // Existing team screens display other ushers' registered profile pictures.
    const [avatar] = owner || document || selfie || !isProfilePhotoKey(key) ? [] :
      await db.select({ id: ushersTable.id }).from(ushersTable).where(eq(ushersTable.profilePhotoKey, key)).limit(1);
    if (!owner && !document && !selfie && !avatar) {
      res.status(404).json({ error: "File not found" });
      return;
    }
  }

  const command = new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key });
  const url = await getSignedUrl(r2Client, command, { expiresIn: 60 });
  res.redirect(url);
});

// PDF generation fetches profile photos with the admin's Bearer token. Browser
// image elements cannot attach that token to the protected /uploads/read URL.
router.get("/uploads/admin-profile-photo", requireAdmin, async (req, res) => {
  res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  const key = req.query.key;
  if (typeof key !== "string" || !isProfilePhotoKey(key)) {
    res.status(400).json({ error: "Invalid profile photo key" });
    return;
  }

  const [usher] = await db.select({ id: ushersTable.id }).from(ushersTable)
    .where(eq(ushersTable.profilePhotoKey, key)).limit(1);
  if (!usher) {
    res.status(404).json({ error: "Profile photo not found" });
    return;
  }

  try {
    const object = await r2Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    if (!object.Body || !object.ContentType?.startsWith("image/")) {
      res.status(415).json({ error: "Invalid profile photo" });
      return;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of object.Body as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) {
        res.status(413).json({ error: "Profile photo is too large" });
        return;
      }
      chunks.push(chunk);
    }
    res.type(object.ContentType).send(Buffer.concat(chunks));
  } catch (error) {
    console.error("[Admin Profile Photo Error]", error);
    res.status(502).json({ error: "Could not load profile photo" });
  }
});

// POST /auth/usher/register
router.post("/auth/usher/register", registrationLimiter, async (req, res) => {
  function rejectFields(fieldErrors: Record<string, string[]>, error = "Please correct the highlighted fields.") {
    res.status(400).json({ error, fieldErrors });
  }

  const parsed = RegisterUsherBody.safeParse(req.body);
  if (!parsed.success) {
    rejectFields(parsed.error.flatten().fieldErrors);
    return;
  }
  const { 
    fullName, phone, email, nationalIdNumber, password, 
    nationalIdDocUrl, nationalIdDocKey,
    nationalIdDocBackUrl, nationalIdDocBackKey,
    profilePhotoUrl, profilePhotoKey, additionalPhotoKey,
    paymentMethod, paymentMethodDetails,
    fullNameArabic, gender, dateOfBirth, height, university, major, languages,
    shoeSize, shirtSize, tShirtSize, pantsSize, shortsSize, dressSize,
    weight, bloodType, sosMobileNumber, fullTimeJob, carAvailable, school
  } = parsed.data;
  const invalidFields: Record<string, string[]> = {};
  if (!/^01[0125][0-9]{8}$/.test(phone)) invalidFields.phone = ["Enter a valid 11-digit Egyptian mobile number."];
  if (!/^[0-9]{14}$/.test(nationalIdNumber)) invalidFields.nationalIdNumber = ["National ID must contain exactly 14 digits."];
  if (gender === "female" && !dressSize) {
    invalidFields.dressSize = ["Select your dress size."];
  }
  if (Object.keys(invalidFields).length) {
    rejectFields(invalidFields);
    return;
  }
  const trimmedPaymentDetails = paymentMethodDetails.trim();
  if (
    paymentMethod === "instapay" &&
    !/^https:\/\/ipn\.eg\/S\/[a-zA-Z0-9._-]+\/instapay\/[a-zA-Z0-9_-]+$/.test(trimmedPaymentDetails)
  ) {
    rejectFields({ paymentMethodDetails: ["Enter a valid InstaPay payment link."] });
    return;
  }
  const scope = registrationScope(req);
  if (!nationalIdDocKey || !issuedUpload(nationalIdDocKey, scope, ["idDocumentFront"])) {
    invalidFields.nationalIdDocKey = ["Upload the front of your National ID again."];
  }
  if (!nationalIdDocBackKey || !issuedUpload(nationalIdDocBackKey, scope, ["idDocumentBack"])) {
    invalidFields.nationalIdDocBackKey = ["Upload the back of your National ID again."];
  }
  if (!profilePhotoKey || !issuedUpload(profilePhotoKey, scope, ["profilePhoto"])) {
    invalidFields.profilePhotoKey = ["Upload your profile photo again."];
  }
  if (!issuedUpload(additionalPhotoKey, scope, ["additionalPhoto"])) {
    invalidFields.additionalPhotoKey = ["Upload your additional photo again."];
  }
  if (Object.keys(invalidFields).length) {
    rejectFields(invalidFields);
    return;
  }
  const photoError = await validateUsherPhotos(profilePhotoKey, additionalPhotoKey);
  if (photoError) { res.status(400).json({ error: photoError }); return; }
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const [usher] = await db.insert(ushersTable).values({
      fullName, phone, email, nationalIdNumber, passwordHash,
      nationalIdDocUrl: nationalIdDocUrl ?? null,
      nationalIdDocKey: nationalIdDocKey ?? null,
      nationalIdDocBackUrl: nationalIdDocBackUrl ?? null,
      nationalIdDocBackKey: nationalIdDocBackKey ?? null,
      profilePhotoUrl: profilePhotoUrl ?? null,
      profilePhotoKey: profilePhotoKey ?? null,
      additionalPhotoKey,
      paymentMethod,
      paymentMethodDetails: trimmedPaymentDetails,
      fullNameArabic: fullNameArabic ?? null,
      gender: gender ?? null,
      dateOfBirth: dateOfBirth ? dateOfBirth.toISOString().split('T')[0] : null,
      height: height ?? null,
      weight: weight ?? null,
      bloodType: bloodType ?? null,
      sosMobileNumber: sosMobileNumber ?? null,
      fullTimeJob: fullTimeJob ?? null,
      carAvailable: carAvailable ?? null,
      school: school ?? null,
      university: university ?? null,
      major: major ?? null,
      languages: languages ?? null,
      shoeSize: shoeSize ?? null,
      dressSize: gender === "female" ? dressSize ?? null : null,
      shirtSize: shirtSize ?? null,
      tShirtSize: tShirtSize ?? null,
      pantsSize: pantsSize ?? null,
      shortsSize: shortsSize ?? null,
      status: "pending",
    }).returning();
    const token = signToken({ type: "usher", id: usher.id });
    setAuthCookie(res, token);
    res.status(201).json({ token, usher });
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } } | undefined;
    if (err?.code === "23505" || err?.cause?.code === "23505") {
      const matches = await db.select({
        email: ushersTable.email, phone: ushersTable.phone, nationalIdNumber: ushersTable.nationalIdNumber,
      }).from(ushersTable).where(
        or(
          eq(ushersTable.email, email),
          eq(ushersTable.phone, phone),
          eq(ushersTable.nationalIdNumber, nationalIdNumber)
        )
      );

      const duplicates: Record<string, string[]> = {};
      if (matches.some(match => match.email === email)) duplicates.email = ["This email address is already registered."];
      if (matches.some(match => match.phone === phone)) duplicates.phone = ["This mobile number is already registered."];
      if (matches.some(match => match.nationalIdNumber === nationalIdNumber)) duplicates.nationalIdNumber = ["This National ID is already registered."];
      const messages = Object.values(duplicates).flat();
      rejectFields(duplicates, messages.length ? messages.join(" ") : "An account with these details already exists.");
      return;
    }
    throw e;
  }
});

// POST /auth/usher/login
router.post("/auth/usher/login", loginLimiter, async (req, res) => {
  console.log("[DEBUG USHER LOGIN] Received login request body:", req.body);
  const parsed = LoginUsherBody.safeParse(req.body);
  if (!parsed.success) {
    console.log("[DEBUG USHER LOGIN] Zod parse failure:", parsed.error.flatten());
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { email, password } = parsed.data;
  const cleanEmail = email.trim().toLowerCase();
  const ushers = await db.select().from(ushersTable);
  console.log("[DEBUG USHER LOGIN] Total ushers in DB:", ushers.length, "| Emails:", ushers.map(u => u.email));
  const usher = ushers.find(u => u.email?.trim().toLowerCase() === cleanEmail);
  if (!usher) {
    console.log("[DEBUG USHER LOGIN] No usher matched email:", cleanEmail);
    res.status(404).json({ error: "This account does not exist" });
    return;
  }
  const isMatch = await bcrypt.compare(password, usher.passwordHash || "");
  console.log("[DEBUG USHER LOGIN] Bcrypt match for password:", isMatch);
  if (!isMatch) {
    console.log("[DEBUG USHER LOGIN] Password mismatch for:", cleanEmail);
    res.status(401).json({ error: "Incorrect password. Please try again." });
    return;
  }
  const token = signToken({ type: "usher", id: usher.id });
  setAuthCookie(res, token);
  res.json({ token, usher });
});

// POST /auth/admin/login
router.post("/auth/admin/login", loginLimiter, async (req, res) => {
  console.log("[DEBUG LOGIN] Received login request body:", req.body);
  const parsed = LoginAdminBody.safeParse(req.body);
  if (!parsed.success) {
    console.log("[DEBUG LOGIN] Zod parse failure:", parsed.error.flatten());
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { email, password } = parsed.data;
  const cleanEmail = email.trim().toLowerCase();
  const admins = await db.select().from(adminsTable);
  console.log("[DEBUG LOGIN] Found admins in DB:", admins.map(a => ({ id: a.id, email: a.email, role: a.role })));
  const admin = admins.find(a => a.email?.trim().toLowerCase() === cleanEmail);
  if (!admin) {
    console.log("[DEBUG LOGIN] No admin matched email:", cleanEmail);
    res.status(404).json({ error: "This account does not exist" });
    return;
  }
  const isMatch = await bcrypt.compare(password, admin.passwordHash || "");
  console.log("[DEBUG LOGIN] Bcrypt match result for password:", isMatch);
  if (!isMatch) {
    res.status(401).json({ error: "Incorrect password. Please try again." });
    return;
  }
  const { passwordHash: _ph, ...adminSafe } = admin;
  const token = signToken({ type: "admin", id: admin.id });
  setAuthCookie(res, token);
  res.json({ token, admin: adminSafe });
});

// GET /auth/me
router.get("/auth/me", requireAuth, async (req, res) => {
  const user = req.user!;

  // Heal missing or stale session cookie when client authenticated via Bearer token
  // so browser <img> requests to /api/uploads/read include the session cookie.
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (bearerToken) {
    const cookieToken = req.cookies?.token;
    if (!cookieToken) {
      setAuthCookie(res, bearerToken);
    } else {
      try {
        const cookieUser = verifyToken(cookieToken);
        if (cookieUser.type === user.type && cookieUser.id !== user.id) {
          setAuthCookie(res, bearerToken);
        }
      } catch {
        setAuthCookie(res, bearerToken);
      }
    }
  }

  if (user.type === "usher") {
    const [usher] = await db.select().from(ushersTable).where(eq(ushersTable.id, user.id));
    if (!usher) { res.status(401).json({ error: "Not found" }); return; }
    res.json({ type: "usher", id: usher.id, name: usher.fullName, email: usher.email, status: usher.status, balance: usher.balance, role: null });
  } else {
    const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.id, user.id));
    if (!admin) { res.status(401).json({ error: "Not found" }); return; }
    res.json({ type: "admin", id: admin.id, name: admin.name, email: admin.email, role: admin.role, canManageFinance: admin.canManageFinance, status: null });
  }
});

// POST /auth/logout
router.post("/auth/logout", (_req, res) => {
  res.clearCookie("token", AUTH_COOKIE_OPTIONS);
  res.json({ ok: true });
});

export default router;
