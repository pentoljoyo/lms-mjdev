import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

dotenv.config();

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = fs.existsSync(configPath)
  ? (JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig)
  : {};

if (
  !firebaseConfig.projectId ||
  firebaseConfig.projectId === 'remixed-project-id'
) {
  console.warn('Peringatan: projectId Firebase belum dikonfigurasi dengan benar.');
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);

const ADMIN_EMAIL = 'wingkingsafitri@gmail.com';
const PORT = Number(process.env.PORT) || 3000;

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'lms_store.json');
const HMAC_KEY_PATH = path.resolve(DATA_DIR, 'hmac_secret.key');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep) || !HMAC_KEY_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

function resolveHmacSecret(): string {
  const envSecret = process.env.PAYMENT_PROOF_SECRET?.trim();
  if (envSecret) return envSecret;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(HMAC_KEY_PATH)) {
    const existing = fs.readFileSync(HMAC_KEY_PATH, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(HMAC_KEY_PATH, generated, { encoding: 'utf8', mode: 0o600 });
  return generated;
}

const HMAC_SECRET = resolveHmacSecret();

type PaymentType = 'course' | 'certificate';
type PaymentStatus = 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
type RequirementMode = 'all_modules' | 'specific_modules' | 'min_percentage';

interface PaymentRecord {
  externalId: string;
  xenditInvoiceId: string;
  invoiceUrl: string;
  userId: string;
  userEmail: string;
  userName: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  paymentType: PaymentType;
  amount: number;
  status: PaymentStatus;
  paymentMethod?: string;
  paymentChannel?: string;
  createdAt: string;
  paidAt?: string;
}

interface ProtectedModuleAsset {
  moduleId: string;
  contentMarkdown: string;
  meetingUrl: string;
}

interface CoursePolicyRecord {
  courseId: string;
  instructorId: string;
  courseCode: string;
  courseTitle: string;
  coursePrice: number;
  certificateEnabled: boolean;
  certificatePrice: number;
  certificateRequirementMode: RequirementMode;
  certificateRequiredModuleIds: string[];
  certificateMinModulePercentage: number;
  certificateMinQuizScore: number;
  certificateRequireLiveAttendance: boolean;
  liveSessionUrl: string;
  modules: Record<string, ProtectedModuleAsset>;
  updatedAt: string;
}

interface IssuedCertificateRecord {
  serialCode: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  completionSummary: string;
  verificationSignature: string;
  issuedAtIso: string;
}

interface StoreData {
  payments: Record<string, PaymentRecord>;
  coursePolicies: Record<string, CoursePolicyRecord>;
  certificates: Record<string, IssuedCertificateRecord>;
}

const DEFAULT_STORE: StoreData = {
  payments: {},
  coursePolicies: {},
  certificates: {},
};

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
    return structuredClone(DEFAULT_STORE);
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      payments: parsed.payments ?? {},
      coursePolicies: parsed.coursePolicies ?? {},
      certificates: parsed.certificates ?? {},
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

let writeQueue = Promise.resolve();

function persistStore(store: StoreData): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = path.resolve(
      DATA_DIR,
      `lms_store.${process.pid}.${Date.now()}.tmp`
    );
    if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Unsafe temp file path');
    }
    await fs.promises.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, STORE_PATH);
  });
  return writeQueue;
}

const store: StoreData = ensureStore();

interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  isAdmin: boolean;
  idToken: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID_RE.test(value);
}

type FsFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  arrayValue?: { values?: FsFieldValue[] };
};

function fsStr(fields: Record<string, FsFieldValue> | undefined, key: string): string {
  return fields?.[key]?.stringValue ?? '';
}

function fsNum(fields: Record<string, FsFieldValue> | undefined, key: string, fallback = 0): number {
  const f = fields?.[key];
  if (!f) return fallback;
  if (typeof f.doubleValue === 'number') return f.doubleValue;
  if (typeof f.integerValue === 'string') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function fsBool(fields: Record<string, FsFieldValue> | undefined, key: string, fallback = false): boolean {
  const f = fields?.[key];
  return typeof f?.booleanValue === 'boolean' ? f.booleanValue : fallback;
}

function fsStrArray(fields: Record<string, FsFieldValue> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => v.stringValue)
    .filter((s): s is string => typeof s === 'string');
}

function firestoreDbRoot(): string | null {
  const projectId = firebaseConfig.projectId?.trim();
  if (!projectId) return null;
  const dbId = firebaseConfig.firestoreDatabaseId?.trim() || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

async function fetchFirestoreDocument(
  relativePath: string,
  idToken: string
): Promise<Record<string, FsFieldValue> | null> {
  const root = firestoreDbRoot();
  if (!root) return null;
  try {
    const resp = await fetch(`${root}/${relativePath}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, FsFieldValue> };
    return json.fields ?? null;
  } catch {
    return null;
  }
}

async function runFirestoreStructuredQuery(
  parentRelativePath: string,
  structuredQuery: Record<string, unknown>,
  idToken: string
): Promise<Array<Record<string, FsFieldValue>>> {
  const root = firestoreDbRoot();
  if (!root) return [];
  try {
    const parentUrl = parentRelativePath ? `${root}/${parentRelativePath}` : root;
    const resp = await fetch(`${parentUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      document?: { fields?: Record<string, FsFieldValue> };
    }>;
    return rows
      .map((r) => r.document?.fields)
      .filter((f): f is Record<string, FsFieldValue> => Boolean(f));
  } catch {
    return [];
  }
}

interface FirestoreCourseSnapshot {
  instructorId: string;
  courseCode: string;
  courseTitle: string;
  coursePrice: number;
  certificateEnabled: boolean;
  certificatePrice: number;
  certificateRequirementMode: RequirementMode;
  certificateRequiredModuleIds: string[];
  certificateMinModulePercentage: number;
  certificateMinQuizScore: number;
  certificateRequireLiveAttendance: boolean;
}

async function fetchAuthoritativeCourseFromFirestore(
  courseId: string,
  idToken: string
): Promise<FirestoreCourseSnapshot | null> {
  if (!isSafeId(courseId)) return null;
  const fields = await fetchFirestoreDocument(`courses/${encodeURIComponent(courseId)}`, idToken);
  if (!fields) return null;
  const modeRaw = fsStr(fields, 'certificateRequirementMode');
  const mode: RequirementMode =
    modeRaw === 'specific_modules' || modeRaw === 'min_percentage'
      ? modeRaw
      : 'all_modules';
  return {
    instructorId: fsStr(fields, 'instructorId'),
    courseCode: fsStr(fields, 'code') || 'KLS',
    courseTitle: fsStr(fields, 'title') || 'Kelas Daring',
    coursePrice: Math.max(0, Math.round(fsNum(fields, 'coursePrice', 0))),
    certificateEnabled: fsBool(fields, 'certificateEnabled', true),
    certificatePrice: Math.max(0, Math.round(fsNum(fields, 'certificatePrice', 0))),
    certificateRequirementMode: mode,
    certificateRequiredModuleIds: fsStrArray(fields, 'certificateRequiredModuleIds').filter(isSafeId),
    certificateMinModulePercentage: Math.max(
      1,
      Math.min(100, Math.round(fsNum(fields, 'certificateMinModulePercentage', 100)))
    ),
    certificateMinQuizScore: Math.max(
      0,
      Math.min(100, Math.round(fsNum(fields, 'certificateMinQuizScore', 0)))
    ),
    certificateRequireLiveAttendance: fsBool(fields, 'certificateRequireLiveAttendance', false),
  };
}

function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isDisallowedIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  const v4MappedMatch = cleaned.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const ipv4 = v4MappedMatch ? v4MappedMatch[1] : net.isIPv4(cleaned) ? cleaned : '';

  if (ipv4) {
    const parts = ipv4.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA fc00::/7
    if (cleaned.startsWith('fe8') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Hanya URL gambar dengan protokol HTTPS yang diizinkan.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL tidak boleh mengandung kredensial.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Host gambar internal tidak diizinkan.');
  }

  if (net.isIP(host)) {
    if (isDisallowedIpAddress(host)) {
      throw new Error('Alamat IP privat atau lokal tidak diizinkan.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Host gambar tidak dapat diselesaikan.');
  }
  for (const rec of records) {
    if (isDisallowedIpAddress(rec.address)) {
      throw new Error('Alamat IP tujuan mengarah ke jaringan privat.');
    }
  }
  return parsed;
}

function detectSafeRasterMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function resolveAllowedRedirectBase(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && isSafeHttpUrl(envUrl)) {
    return envUrl.replace(/\/$/, '');
  }
  const proto =
    (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
    req.protocol ||
    'http';
  const host =
    (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
    req.get('host') ||
    `localhost:${PORT}`;
  return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

function signCertificatePayload(
  serialCode: string,
  courseId: string,
  studentId: string,
  issuedAtIso: string
): string {
  return crypto
    .createHmac('sha256', HMAC_SECRET)
    .update(`${serialCode}|${courseId}|${studentId}|${issuedAtIso}`)
    .digest('hex');
}

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function resolveIsAdmin(
  email: string,
  emailVerified: boolean,
  idToken: string
): Promise<boolean> {
  const emailLower = email.trim().toLowerCase();
  if (!emailVerified || !emailLower) return false;
  if (emailLower === ADMIN_EMAIL) return true;
  const adminDoc = await fetchFirestoreDocument(
    `adminUsers/${encodeURIComponent(emailLower)}`,
    idToken
  );
  if (!adminDoc) return false;
  return fsStr(adminDoc, 'email').trim().toLowerCase() === emailLower;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token autentikasi diperlukan.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token autentikasi kosong.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Email akun Google belum terverifikasi.' });
      return;
    }
    const email = typeof decoded.email === 'string' ? decoded.email : '';
    const emailVerified = Boolean(decoded.email_verified);
    const isAdmin = await resolveIsAdmin(email, emailVerified, token);
    req.authUser = {
      uid: decoded.uid,
      email,
      name:
        typeof decoded.name === 'string' && decoded.name.trim()
          ? decoded.name.trim()
          : email.split('@')[0] || 'Peserta',
      emailVerified,
      isAdmin,
      idToken: token,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Sesi autentikasi tidak valid atau kedaluwarsa.' });
  }
}

function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser?.isAdmin) {
    res.status(403).json({
      error: 'FORBIDDEN_ADMIN_ONLY',
      message: 'Akses ditolak. Fitur ini khusus Admin platform yang terdaftar.',
    });
    return;
  }
  next();
}

interface XenditInvoiceResponse {
  id: string;
  external_id: string;
  status: string;
  amount: number;
  paid_amount?: number;
  invoice_url: string;
  payment_method?: string;
  payment_channel?: string;
  paid_at?: string;
}

async function fetchXenditInvoice(invoiceId: string): Promise<XenditInvoiceResponse> {
  const secretKey = process.env.XENDIT_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error('XENDIT_NOT_CONFIGURED');
  }
  const authHeader = Buffer.from(`${secretKey}:`).toString('base64');
  const response = await fetch(
    `https://api.xendit.co/v2/invoices/${encodeURIComponent(invoiceId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Basic ${authHeader}`,
      },
    }
  );
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`XENDIT_API_ERROR:${response.status}:${errText.slice(0, 200)}`);
  }
  return (await response.json()) as XenditInvoiceResponse;
}

function hasPaidEntitlement(
  userId: string,
  courseId: string,
  paymentType: PaymentType
): boolean {
  return Object.values(store.payments).some(
    (p) =>
      p.userId === userId &&
      p.courseId === courseId &&
      p.paymentType === paymentType &&
      p.status === 'PAID'
  );
}

async function syncPendingInvoicesForUser(
  userId: string,
  courseId: string
): Promise<void> {
  const secretKey = process.env.XENDIT_SECRET_KEY?.trim();
  if (!secretKey) return;

  const pending = Object.values(store.payments).filter(
    (p) =>
      p.userId === userId &&
      p.courseId === courseId &&
      p.status === 'PENDING' &&
      p.xenditInvoiceId
  );

  let changed = false;
  for (const record of pending) {
    try {
      const remote = await fetchXenditInvoice(record.xenditInvoiceId);
      const remoteStatus = remote.status?.toUpperCase();
      if (
        (remoteStatus === 'PAID' || remoteStatus === 'SETTLED') &&
        (remote.paid_amount ?? remote.amount) >= record.amount
      ) {
        record.status = 'PAID';
        record.paidAt = remote.paid_at || new Date().toISOString();
        record.paymentMethod = remote.payment_method;
        record.paymentChannel = remote.payment_channel;
        changed = true;
      } else if (remoteStatus === 'EXPIRED') {
        record.status = 'EXPIRED';
        changed = true;
      }
    } catch {
      // Keep current pending state on transient Xendit API network error
    }
  }

  if (changed) {
    await persistStore(store);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get(
    '/api/payments/config-status',
    requireFirebaseAuth,
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({
        xenditConfigured: Boolean(process.env.XENDIT_SECRET_KEY?.trim()),
        webhookConfigured: Boolean(process.env.XENDIT_WEBHOOK_TOKEN?.trim()),
      });
    }
  );

  // Admin-only cleanup of server-side course policy store after course deletion
  app.delete(
    '/api/admin/courses/:courseId',
    requireFirebaseAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const { courseId } = req.params;
      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'ID kelas tidak valid.' });
        return;
      }

      if (store.coursePolicies[courseId]) {
        delete store.coursePolicies[courseId];
        await persistStore(store);
      }

      res.json({ ok: true, courseId });
    }
  );

  // Sync authoritative course pricing, certificate policy, and protected paid assets
  app.post(
    '/api/courses/:courseId/policy',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const { courseId } = req.params;
      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'ID kelas tidak valid.' });
        return;
      }

      const existingPolicy = store.coursePolicies[courseId];
      if (
        existingPolicy &&
        existingPolicy.instructorId !== authUser.uid &&
        !authUser.isAdmin
      ) {
        res.status(403).json({ error: 'Hanya pengajar kelas yang dapat mengubah kebijakan kelas.' });
        return;
      }

      const firestoreCourse = await fetchAuthoritativeCourseFromFirestore(
        courseId,
        authUser.idToken
      );
      if (
        firestoreCourse &&
        firestoreCourse.instructorId &&
        firestoreCourse.instructorId !== authUser.uid &&
        !authUser.isAdmin
      ) {
        res.status(403).json({ error: 'Hanya pengajar kelas pemilik yang dapat menyinkronkan kebijakan.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const courseCode =
        typeof body.courseCode === 'string'
          ? body.courseCode.trim().slice(0, 20)
          : existingPolicy?.courseCode || 'KLS';
      const courseTitle =
        typeof body.courseTitle === 'string'
          ? body.courseTitle.trim().slice(0, 120)
          : existingPolicy?.courseTitle || 'Kelas Daring';
      const coursePrice = Math.max(
        0,
        Math.min(100_000_000, Math.round(Number(body.coursePrice) || 0))
      );
      const certificateEnabled =
        typeof body.certificateEnabled === 'boolean'
          ? body.certificateEnabled
          : existingPolicy?.certificateEnabled ?? true;
      const certificatePrice = Math.max(
        0,
        Math.min(100_000_000, Math.round(Number(body.certificatePrice) || 0))
      );
      const modeRaw = body.certificateRequirementMode;
      const certificateRequirementMode: RequirementMode =
        modeRaw === 'specific_modules' || modeRaw === 'min_percentage'
          ? modeRaw
          : 'all_modules';
      const certificateRequiredModuleIds = Array.isArray(
        body.certificateRequiredModuleIds
      )
        ? body.certificateRequiredModuleIds
            .filter((id): id is string => isSafeId(id))
            .slice(0, 100)
        : existingPolicy?.certificateRequiredModuleIds ?? [];
      const certificateMinModulePercentage = Math.max(
        1,
        Math.min(100, Math.round(Number(body.certificateMinModulePercentage) || 100))
      );
      const certificateMinQuizScore = Math.max(
        0,
        Math.min(100, Math.round(Number(body.certificateMinQuizScore) || 0))
      );
      const certificateRequireLiveAttendance = Boolean(
        body.certificateRequireLiveAttendance
      );
      const liveSessionUrl =
        typeof body.liveSessionUrl === 'string' && isSafeHttpUrl(body.liveSessionUrl)
          ? body.liveSessionUrl.trim().slice(0, 500)
          : existingPolicy?.liveSessionUrl || '';

      const modulesMap: Record<string, ProtectedModuleAsset> = {
        ...(existingPolicy?.modules ?? {}),
      };
      if (Array.isArray(body.protectedModules)) {
        for (const item of body.protectedModules.slice(0, 100)) {
          if (item && typeof item === 'object') {
            const m = item as Record<string, unknown>;
            if (isSafeId(m.moduleId)) {
              modulesMap[m.moduleId] = {
                moduleId: m.moduleId,
                contentMarkdown:
                  typeof m.contentMarkdown === 'string'
                    ? m.contentMarkdown.slice(0, 8000)
                    : '',
                meetingUrl:
                  typeof m.meetingUrl === 'string' && isSafeHttpUrl(m.meetingUrl)
                    ? m.meetingUrl.trim().slice(0, 500)
                    : '',
              };
            }
          }
        }
      }

      store.coursePolicies[courseId] = {
        courseId,
        instructorId:
          firestoreCourse?.instructorId ||
          existingPolicy?.instructorId ||
          authUser.uid,
        courseCode,
        courseTitle,
        coursePrice,
        certificateEnabled,
        certificatePrice,
        certificateRequirementMode,
        certificateRequiredModuleIds,
        certificateMinModulePercentage,
        certificateMinQuizScore,
        certificateRequireLiveAttendance,
        liveSessionUrl,
        modules: modulesMap,
        updatedAt: new Date().toISOString(),
      };

      await persistStore(store);
      res.json({ ok: true });
    }
  );

  // Serve protected paid course content ONLY when payment is verified (or free/instructor)
  app.get(
    '/api/courses/:courseId/unlocked-content',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const { courseId } = req.params;
      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'ID kelas tidak valid.' });
        return;
      }

      await syncPendingInvoicesForUser(authUser.uid, courseId);
      const policy = store.coursePolicies[courseId];
      const fsCourse = !policy
        ? await fetchAuthoritativeCourseFromFirestore(courseId, authUser.idToken)
        : null;

      if (!policy && !fsCourse) {
        res.json({ unlocked: true, liveSessionUrl: '', modules: {} });
        return;
      }

      const effectiveInstructorId = policy?.instructorId || fsCourse?.instructorId || '';
      const effectiveCoursePrice = policy ? policy.coursePrice : fsCourse?.coursePrice ?? 0;

      const isOwnerOrAdmin =
        effectiveInstructorId === authUser.uid || authUser.isAdmin;
      const isPaid =
        effectiveCoursePrice === 0 ||
        hasPaidEntitlement(authUser.uid, courseId, 'course');

      if (!isOwnerOrAdmin && !isPaid) {
        res.status(402).json({
          unlocked: false,
          error: 'PAYMENT_REQUIRED',
          coursePrice: effectiveCoursePrice,
        });
        return;
      }

      res.json({
        unlocked: true,
        liveSessionUrl: policy?.liveSessionUrl || '',
        modules: policy?.modules || {},
      });
    }
  );

  // Check current user's payment status and transaction list for a course
  app.get(
    '/api/payments/status',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const courseId = req.query.courseId;
      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'Parameter courseId tidak valid.' });
        return;
      }

      await syncPendingInvoicesForUser(authUser.uid, courseId);

      const userPayments = Object.values(store.payments)
        .filter((p) => p.userId === authUser.uid && p.courseId === courseId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const coursePaid = hasPaidEntitlement(authUser.uid, courseId, 'course');
      const certificatePaid = hasPaidEntitlement(
        authUser.uid,
        courseId,
        'certificate'
      );

      res.json({
        coursePaid,
        certificatePaid,
        payments: userPayments,
        xenditConfigured: Boolean(process.env.XENDIT_SECRET_KEY?.trim()),
      });
    }
  );

  // Create real Xendit Invoice (server-side only secret key)
  app.post(
    '/api/payments/xendit/create-invoice',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const secretKey = process.env.XENDIT_SECRET_KEY?.trim();
      if (!secretKey) {
        res.status(503).json({
          error: 'XENDIT_NOT_CONFIGURED',
          message:
            'Kunci rahasia Xendit (XENDIT_SECRET_KEY) belum diatur pada Secrets server.',
        });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const courseId = body.courseId;
      const paymentType = body.paymentType;

      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'ID kelas tidak valid.' });
        return;
      }
      if (paymentType !== 'course' && paymentType !== 'certificate') {
        res.status(400).json({ error: 'Tipe pembayaran tidak valid.' });
        return;
      }

      const policy = store.coursePolicies[courseId];
      const fsCourse = !policy
        ? await fetchAuthoritativeCourseFromFirestore(courseId, authUser.idToken)
        : null;
      if (!policy && !fsCourse) {
        res.status(404).json({ error: 'Kebijakan tarif kelas tidak ditemukan.' });
        return;
      }
      const authoritativeAmount = policy
        ? paymentType === 'course'
          ? policy.coursePrice
          : policy.certificatePrice
        : paymentType === 'course'
          ? fsCourse!.coursePrice
          : fsCourse!.certificatePrice;

      if (
        !Number.isFinite(authoritativeAmount) ||
        authoritativeAmount < 1000 ||
        authoritativeAmount > 100_000_000
      ) {
        res.status(400).json({
          error: 'Nominal pembayaran harus antara Rp 1.000 hingga Rp 100.000.000.',
        });
        return;
      }

      // If already paid, return existing paid status instead of double charging
      if (hasPaidEntitlement(authUser.uid, courseId, paymentType)) {
        res.status(409).json({
          error: 'ALREADY_PAID',
          message: 'Pembayaran untuk item ini sudah lunas dan terverifikasi.',
        });
        return;
      }

      const courseCode =
        policy?.courseCode ||
        (typeof body.courseCode === 'string'
          ? body.courseCode.trim().slice(0, 20)
          : 'KLS');
      const courseTitle =
        policy?.courseTitle ||
        (typeof body.courseTitle === 'string'
          ? body.courseTitle.trim().slice(0, 120)
          : 'Kelas Daring Cendekia');

      const externalId = `cdk_${paymentType}_${courseId.slice(0, 24)}_${authUser.uid.slice(0, 12)}_${Date.now()}`
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 100);

      const redirectBase = resolveAllowedRedirectBase(req);
      const successUrl = `${redirectBase}/?payment=success&external_id=${encodeURIComponent(externalId)}&course_id=${encodeURIComponent(courseId)}`;
      const failureUrl = `${redirectBase}/?payment=failed&external_id=${encodeURIComponent(externalId)}&course_id=${encodeURIComponent(courseId)}`;

      const description =
        paymentType === 'course'
          ? `Akses Kelas Daring ${courseCode} — ${courseTitle}`
          : `Penerbitan Sertifikat ${courseCode} — ${courseTitle}`;

      try {
        const authHeader = Buffer.from(`${secretKey}:`).toString('base64');
        const xenditResp = await fetch('https://api.xendit.co/v2/invoices', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            external_id: externalId,
            amount: authoritativeAmount,
            payer_email: authUser.email || undefined,
            description,
            currency: 'IDR',
            invoice_duration: 86400,
            success_redirect_url: successUrl,
            failure_redirect_url: failureUrl,
            customer: {
              given_names: authUser.name,
              email: authUser.email || undefined,
            },
            metadata: {
              userId: authUser.uid,
              courseId,
              paymentType,
            },
          }),
        });

        if (!xenditResp.ok) {
          const errBody = await xenditResp.text();
          res.status(502).json({
            error: 'XENDIT_INVOICE_FAILED',
            message: `Gagal membuat tagihan Xendit (${xenditResp.status}): ${errBody.slice(0, 200)}`,
          });
          return;
        }

        const invoice = (await xenditResp.json()) as XenditInvoiceResponse;
        if (!isSafeHttpUrl(invoice.invoice_url)) {
          res.status(502).json({ error: 'URL pembayaran Xendit tidak valid.' });
          return;
        }

        const record: PaymentRecord = {
          externalId,
          xenditInvoiceId: invoice.id,
          invoiceUrl: invoice.invoice_url,
          userId: authUser.uid,
          userEmail: authUser.email,
          userName: authUser.name,
          courseId,
          courseCode,
          courseTitle,
          paymentType,
          amount: authoritativeAmount,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        };

        store.payments[externalId] = record;
        await persistStore(store);

        res.json({
          externalId,
          invoiceId: invoice.id,
          invoiceUrl: invoice.invoice_url,
          amount: authoritativeAmount,
          status: record.status,
        });
      } catch (err) {
        res.status(502).json({
          error: 'XENDIT_NETWORK_ERROR',
          message:
            err instanceof Error
              ? err.message
              : 'Tidak dapat terhubung ke layanan Xendit.',
        });
      }
    }
  );

  // Explicit verification endpoint (polls Xendit API directly for a user's invoice)
  app.post(
    '/api/payments/xendit/verify',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const externalId = typeof body.externalId === 'string' ? body.externalId.trim() : '';

      if (!isSafeId(externalId)) {
        res.status(400).json({ error: 'externalId tidak valid.' });
        return;
      }

      const record = store.payments[externalId];
      if (!record || (record.userId !== authUser.uid && !authUser.isAdmin)) {
        res.status(404).json({ error: 'Transaksi pembayaran tidak ditemukan.' });
        return;
      }

      if (record.status === 'PAID') {
        res.json({ paid: true, payment: record });
        return;
      }

      try {
        const remote = await fetchXenditInvoice(record.xenditInvoiceId);
        const remoteStatus = remote.status?.toUpperCase();
        if (
          (remoteStatus === 'PAID' || remoteStatus === 'SETTLED') &&
          (remote.paid_amount ?? remote.amount) >= record.amount
        ) {
          record.status = 'PAID';
          record.paidAt = remote.paid_at || new Date().toISOString();
          record.paymentMethod = remote.payment_method;
          record.paymentChannel = remote.payment_channel;
          await persistStore(store);
          res.json({ paid: true, payment: record });
          return;
        }
        if (remoteStatus === 'EXPIRED') {
          record.status = 'EXPIRED';
          await persistStore(store);
        }
        res.json({ paid: false, status: record.status, payment: record });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memverifikasi Xendit.';
        res.status(message === 'XENDIT_NOT_CONFIGURED' ? 503 : 502).json({ error: message });
      }
    }
  );

  // Xendit Webhook Endpoint (verifies x-callback-token using timingSafeEqual + double-checks Xendit API)
  app.post('/api/payments/xendit/webhook', async (req: Request, res: Response) => {
    const expectedToken = process.env.XENDIT_WEBHOOK_TOKEN?.trim();
    if (!expectedToken) {
      res.status(503).json({ error: 'Webhook verification token not configured.' });
      return;
    }

    const incomingToken = req.headers['x-callback-token'];
    if (
      typeof incomingToken !== 'string' ||
      !timingSafeMatch(expectedToken, incomingToken.trim())
    ) {
      res.status(401).json({ error: 'Invalid callback token.' });
      return;
    }

    const payload = req.body as Record<string, unknown>;
    const externalId = typeof payload.external_id === 'string' ? payload.external_id.trim() : '';
    const invoiceId = typeof payload.id === 'string' ? payload.id.trim() : '';

    if (!isSafeId(externalId) || !invoiceId) {
      res.status(400).json({ error: 'Invalid webhook payload.' });
      return;
    }

    const record = store.payments[externalId];
    if (!record || record.xenditInvoiceId !== invoiceId) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    // Verify directly against Xendit API if secret key is configured
    try {
      let verifiedStatus =
        typeof payload.status === 'string' ? payload.status.toUpperCase() : '';
      let paidAmount = Number(payload.paid_amount ?? payload.amount ?? 0);
      let paymentMethod =
        typeof payload.payment_method === 'string' ? payload.payment_method : undefined;
      let paymentChannel =
        typeof payload.payment_channel === 'string' ? payload.payment_channel : undefined;

      if (process.env.XENDIT_SECRET_KEY?.trim()) {
        const remote = await fetchXenditInvoice(invoiceId);
        verifiedStatus = remote.status?.toUpperCase();
        paidAmount = Number(remote.paid_amount ?? remote.amount ?? 0);
        paymentMethod = remote.payment_method;
        paymentChannel = remote.payment_channel;
      }

      if (
        (verifiedStatus === 'PAID' || verifiedStatus === 'SETTLED') &&
        paidAmount >= record.amount
      ) {
        record.status = 'PAID';
        record.paidAt = new Date().toISOString();
        record.paymentMethod = paymentMethod;
        record.paymentChannel = paymentChannel;
        await persistStore(store);
      } else if (verifiedStatus === 'EXPIRED') {
        record.status = 'EXPIRED';
        await persistStore(store);
      }

      res.json({ received: true });
    } catch {
      res.status(500).json({ error: 'Webhook verification failed.' });
    }
  });

  // Server-authorized Certificate Issuance (verifies course & certificate payments + creates HMAC signature)
  app.post(
    '/api/certificates/issue',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const courseId = body.courseId;
      if (!isSafeId(courseId)) {
        res.status(400).json({ error: 'ID kelas tidak valid.' });
        return;
      }

      await syncPendingInvoicesForUser(authUser.uid, courseId);
      const policy = store.coursePolicies[courseId];
      const fsCourse = await fetchAuthoritativeCourseFromFirestore(courseId, authUser.idToken);
      const effectivePolicy = policy || fsCourse;

      if (!effectivePolicy) {
        res.status(404).json({ error: 'Data kelas tidak ditemukan untuk penerbitan sertifikat.' });
        return;
      }

      const isOwnerOrAdmin =
        effectivePolicy.instructorId === authUser.uid || authUser.isAdmin;

      if (!effectivePolicy.certificateEnabled) {
        res.status(403).json({ error: 'Sertifikat tidak diaktifkan untuk kelas ini.' });
        return;
      }

      if (
        effectivePolicy.coursePrice > 0 &&
        !isOwnerOrAdmin &&
        !hasPaidEntitlement(authUser.uid, courseId, 'course')
      ) {
        res.status(402).json({
          error: 'COURSE_PAYMENT_REQUIRED',
          message: 'Pembayaran akses kelas harus lunas sebelum menerbitkan sertifikat.',
        });
        return;
      }

      if (
        effectivePolicy.certificatePrice > 0 &&
        !isOwnerOrAdmin &&
        !hasPaidEntitlement(authUser.uid, courseId, 'certificate')
      ) {
        res.status(402).json({
          error: 'CERTIFICATE_PAYMENT_REQUIRED',
          message: 'Pembayaran sertifikat melalui Xendit diperlukan sebelum penerbitan.',
        });
        return;
      }

      // Read authoritative enrollment, modules, and submissions from Firestore when available
      const enrollmentFields = await fetchFirestoreDocument(
        `courses/${encodeURIComponent(courseId)}/enrollments/${encodeURIComponent(authUser.uid)}`,
        authUser.idToken
      );
      const moduleRows = await runFirestoreStructuredQuery(
        `courses/${encodeURIComponent(courseId)}`,
        {
          from: [{ collectionId: 'modules' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'isPublic' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
        },
        authUser.idToken
      );
      const submissionRows = await runFirestoreStructuredQuery(
        `courses/${encodeURIComponent(courseId)}`,
        {
          from: [{ collectionId: 'submissions' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'studentId' },
              op: 'EQUAL',
              value: { stringValue: authUser.uid },
            },
          },
        },
        authUser.idToken
      );

      const validModuleIds = new Set(
        moduleRows.map((row) => fsStr(row, 'id')).filter(isSafeId)
      );
      const rawCompleted = enrollmentFields
        ? fsStrArray(enrollmentFields, 'completedModuleIds').filter(isSafeId)
        : [];
      const completedModuleIds =
        validModuleIds.size > 0
          ? rawCompleted.filter((id) => validModuleIds.has(id))
          : rawCompleted;
      const totalModules = moduleRows.length;
      const bestQuizScore =
        submissionRows.length > 0
          ? Math.max(...submissionRows.map((row) => fsNum(row, 'score', 0)))
          : 0;
      const attendedCount = enrollmentFields
        ? fsStrArray(enrollmentFields, 'attendedSessions').length
        : 0;

      if (effectivePolicy.certificateRequirementMode === 'all_modules') {
        if (totalModules === 0 || completedModuleIds.length < totalModules) {
          res.status(400).json({
            error: 'PREREQUISITES_NOT_MET',
            message: 'Seluruh modul pembelajaran harus diselesaikan terlebih dahulu.',
          });
          return;
        }
      } else if (effectivePolicy.certificateRequirementMode === 'specific_modules') {
        const completedSet = new Set(completedModuleIds);
        const missing = effectivePolicy.certificateRequiredModuleIds.filter(
          (id) => !completedSet.has(id)
        );
        if (missing.length > 0) {
          res.status(400).json({
            error: 'PREREQUISITES_NOT_MET',
            message: 'Modul wajib yang ditentukan pengajar belum seluruhnya selesai.',
          });
          return;
        }
      } else if (effectivePolicy.certificateRequirementMode === 'min_percentage') {
        const pct =
          totalModules > 0 ? (completedModuleIds.length / totalModules) * 100 : 0;
        if (pct < effectivePolicy.certificateMinModulePercentage) {
          res.status(400).json({
            error: 'PREREQUISITES_NOT_MET',
            message: `Progres modul minimal ${effectivePolicy.certificateMinModulePercentage}% belum terpenuhi.`,
          });
          return;
        }
      }

      if (
        effectivePolicy.certificateMinQuizScore > 0 &&
        bestQuizScore < effectivePolicy.certificateMinQuizScore
      ) {
        res.status(400).json({
          error: 'PREREQUISITES_NOT_MET',
          message: `Skor kuis minimal ${effectivePolicy.certificateMinQuizScore} belum terpenuhi.`,
        });
        return;
      }

      if (effectivePolicy.certificateRequireLiveAttendance && attendedCount < 1) {
        res.status(400).json({
          error: 'PREREQUISITES_NOT_MET',
          message: 'Presensi minimal 1 sesi kelas daring live belum tercatat.',
        });
        return;
      }

      const rawCourseCode =
        fsCourse?.courseCode ||
        (typeof body.courseCode === 'string' && body.courseCode.trim()
          ? body.courseCode.trim()
          : policy?.courseCode || 'KLS');
      const trimmedCode = rawCourseCode.trim().slice(0, 20);
      const courseCode = trimmedCode.length >= 2 ? trimmedCode : 'KLS';

      const rawCourseTitle =
        fsCourse?.courseTitle ||
        (typeof body.courseTitle === 'string' && body.courseTitle.trim()
          ? body.courseTitle.trim()
          : policy?.courseTitle || 'Kelas Daring');
      const trimmedTitle = rawCourseTitle.trim().slice(0, 120);
      const courseTitle = trimmedTitle.length >= 3 ? trimmedTitle : 'Kelas Daring';

      const instructorId =
        fsCourse?.instructorId ||
        (isSafeId(body.instructorId) ? body.instructorId : '') ||
        policy?.instructorId ||
        authUser.uid;
      const instructorName =
        typeof body.instructorName === 'string' && body.instructorName.trim()
          ? body.instructorName.trim().slice(0, 100)
          : 'Pengajar Kelas';
      const studentName =
        typeof body.studentName === 'string' && body.studentName.trim()
          ? body.studentName.trim().slice(0, 100)
          : (authUser.name || 'Peserta').slice(0, 100) || 'Peserta';
      const rawSummary =
        typeof body.completionSummary === 'string' && body.completionSummary.trim()
          ? body.completionSummary.trim().slice(0, 240)
          : '';
      const completionSummary =
        rawSummary.length >= 3
          ? rawSummary
          : 'Telah memenuhi seluruh prasyarat penyelesaian modul kelas daring.';

      const forceRegenerateSerial = body.forceRegenerateSerial === true;

      // Return existing issued certificate if already generated for (courseId, studentId)
      const existingCert = Object.values(store.certificates).find(
        (c) => c.courseId === courseId && c.studentId === authUser.uid
      );
      if (existingCert && !forceRegenerateSerial) {
        let updatedExisting = false;
        if (existingCert.instructorId !== instructorId) {
          existingCert.instructorId = instructorId;
          updatedExisting = true;
        }
        if (existingCert.courseCode !== courseCode) {
          existingCert.courseCode = courseCode;
          updatedExisting = true;
        }
        if (existingCert.courseTitle !== courseTitle) {
          existingCert.courseTitle = courseTitle;
          updatedExisting = true;
        }
        if (updatedExisting) {
          await persistStore(store);
        }
        res.json(existingCert);
        return;
      }

      if (existingCert && forceRegenerateSerial) {
        delete store.certificates[existingCert.serialCode];
      }

      const codeSlug = courseCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'CDK';
      const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
      const serialCode = `CERT-${codeSlug}-${new Date().getFullYear()}-${randomHex}`.slice(
        0,
        64
      );
      const issuedAtIso = new Date().toISOString();
      const verificationSignature = signCertificatePayload(
        serialCode,
        courseId,
        authUser.uid,
        issuedAtIso
      );

      const certRecord: IssuedCertificateRecord = {
        serialCode,
        courseId,
        courseCode,
        courseTitle,
        instructorId,
        instructorName,
        studentId: authUser.uid,
        studentName,
        completionSummary,
        verificationSignature,
        issuedAtIso,
      };

      store.certificates[serialCode] = certRecord;
      await persistStore(store);

      res.json(certRecord);
    }
  );

  // Certificate verification endpoint by serialCode
  app.get(
    '/api/certificates/verify/:serialCode',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { serialCode } = req.params;
      if (!isSafeId(serialCode)) {
        res.status(400).json({ error: 'Format nomor seri sertifikat tidak valid.' });
        return;
      }

      const cert = store.certificates[serialCode];
      if (!cert) {
        res.status(404).json({ valid: false, error: 'Sertifikat tidak ditemukan di registri server.' });
        return;
      }

      const expectedSig = signCertificatePayload(
        cert.serialCode,
        cert.courseId,
        cert.studentId,
        cert.issuedAtIso
      );
      const valid = timingSafeMatch(expectedSig, cert.verificationSignature);

      res.json({
        valid,
        certificate: {
          serialCode: cert.serialCode,
          courseCode: cert.courseCode,
          courseTitle: cert.courseTitle,
          studentName: cert.studentName,
          instructorName: cert.instructorName,
          completionSummary: cert.completionSummary,
          issuedAtIso: cert.issuedAtIso,
        },
      });
    }
  );

  // Authenticated, SSRF-hardened proxy for custom HTTPS certificate images (background, logo, signature)
  app.get(
    '/api/certificates/background-proxy',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      let rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || rawUrl.length > 600) {
        res.status(400).json({ error: 'URL gambar latar tidak valid.' });
        return;
      }

      // Normalize Google Drive viewer links into direct binary view links
      const driveFileMatch = rawUrl.match(
        /^https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,128})(?:\/|$|\?)/
      );
      const driveOpenMatch = rawUrl.match(
        /^https:\/\/drive\.google\.com\/open\?(?:.*&)?id=([a-zA-Z0-9_-]{10,128})(?:&|$)/
      );
      if (driveFileMatch?.[1]) {
        rawUrl = `https://drive.google.com/uc?export=view&id=${driveFileMatch[1]}`;
      } else if (driveOpenMatch?.[1]) {
        rawUrl = `https://drive.google.com/uc?export=view&id=${driveOpenMatch[1]}`;
      }

      try {
        let currentUrl = await assertSafePublicHttpsUrl(rawUrl);
        let upstream: globalThis.Response | null = null;

        for (let hops = 0; hops < 6; hops += 1) {
          const resp = await fetch(currentUrl.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(8000),
            headers: {
              Accept: 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.8',
              'User-Agent': 'CendekiaLMS-ImageProxy/1.0',
            },
          });

          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc) {
              res.status(502).json({ error: 'Redirect gambar tidak memiliki tujuan.' });
              return;
            }
            const nextResolved = new URL(loc, currentUrl);
            currentUrl = await assertSafePublicHttpsUrl(nextResolved.toString());
            continue;
          }

          upstream = resp;
          break;
        }

        if (!upstream || !upstream.ok) {
          res.status(502).json({ error: 'Gagal mengunduh gambar latar dari URL sumber.' });
          return;
        }

        const contentLengthHeader = Number(upstream.headers.get('content-length') || 0);
        const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
        if (contentLengthHeader > MAX_IMAGE_BYTES) {
          res.status(413).json({ error: 'Ukuran gambar latar maksimal 5 MB.' });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              totalBytes += value.byteLength;
              if (totalBytes > MAX_IMAGE_BYTES) {
                await reader.cancel();
                res.status(413).json({ error: 'Ukuran gambar latar melebihi 5 MB.' });
                return;
              }
              chunks.push(Buffer.from(value));
            }
          }
        }

        const buffer = Buffer.concat(chunks);
        const detectedMime = detectSafeRasterMime(buffer);
        if (!detectedMime) {
          res.status(415).json({
            error: 'Format gambar harus berupa PNG, JPG/JPEG, WebP, atau GIF.',
          });
          return;
        }

        res.setHeader('Content-Type', detectedMime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(buffer);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memuat gambar latar.';
        const status =
          msg.includes('diizinkan') || msg.includes('privat') || msg.includes('protokol')
            ? 400
            : 502;
        res.status(status).json({ error: msg });
      }
    }
  );

  // Admin-only payment revenue, per-course buyer aggregation, and certificate ledger analytics
  app.get(
    '/api/admin/analytics',
    requireFirebaseAuth,
    requireAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      const secretKey = process.env.XENDIT_SECRET_KEY?.trim();
      if (secretKey) {
        const recentPending = Object.values(store.payments)
          .filter((p) => p.status === 'PENDING' && p.xenditInvoiceId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 15);

        let changed = false;
        for (const record of recentPending) {
          try {
            const remote = await fetchXenditInvoice(record.xenditInvoiceId);
            const remoteStatus = remote.status?.toUpperCase();
            if (
              (remoteStatus === 'PAID' || remoteStatus === 'SETTLED') &&
              (remote.paid_amount ?? remote.amount) >= record.amount
            ) {
              record.status = 'PAID';
              record.paidAt = remote.paid_at || new Date().toISOString();
              record.paymentMethod = remote.payment_method;
              record.paymentChannel = remote.payment_channel;
              changed = true;
            } else if (remoteStatus === 'EXPIRED') {
              record.status = 'EXPIRED';
              changed = true;
            }
          } catch {
            // Skip transient errors during batch sync
          }
        }
        if (changed) {
          await persistStore(store);
        }
      }

      const allPayments = Object.values(store.payments).sort((a, b) =>
        (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt)
      );

      let totalRevenueIdr = 0;
      let courseRevenueIdr = 0;
      let certificateRevenueIdr = 0;
      let paidTransactionsCount = 0;
      let pendingTransactionsCount = 0;
      let failedOrExpiredCount = 0;

      const uniquePayingUsers = new Set<string>();
      const channelTotals: Record<string, { channel: string; count: number; totalAmountIdr: number }> = {};
      const courseAgg: Record<
        string,
        {
          courseId: string;
          courseCode: string;
          courseTitle: string;
          totalRevenueIdr: number;
          courseRevenueIdr: number;
          certificateRevenueIdr: number;
          courseBuyers: Set<string>;
          certificateBuyers: Set<string>;
          pendingCount: number;
        }
      > = {};

      for (const p of allPayments) {
        if (!courseAgg[p.courseId]) {
          courseAgg[p.courseId] = {
            courseId: p.courseId,
            courseCode: p.courseCode,
            courseTitle: p.courseTitle,
            totalRevenueIdr: 0,
            courseRevenueIdr: 0,
            certificateRevenueIdr: 0,
            courseBuyers: new Set<string>(),
            certificateBuyers: new Set<string>(),
            pendingCount: 0,
          };
        }

        if (p.status === 'PAID') {
          paidTransactionsCount += 1;
          totalRevenueIdr += p.amount;
          uniquePayingUsers.add(p.userId);
          courseAgg[p.courseId].totalRevenueIdr += p.amount;

          if (p.paymentType === 'course') {
            courseRevenueIdr += p.amount;
            courseAgg[p.courseId].courseRevenueIdr += p.amount;
            courseAgg[p.courseId].courseBuyers.add(p.userId);
          } else {
            certificateRevenueIdr += p.amount;
            courseAgg[p.courseId].certificateRevenueIdr += p.amount;
            courseAgg[p.courseId].certificateBuyers.add(p.userId);
          }

          const ch = (p.paymentChannel || p.paymentMethod || 'Xendit Invoice').trim();
          if (!channelTotals[ch]) {
            channelTotals[ch] = { channel: ch, count: 0, totalAmountIdr: 0 };
          }
          channelTotals[ch].count += 1;
          channelTotals[ch].totalAmountIdr += p.amount;
        } else if (p.status === 'PENDING') {
          pendingTransactionsCount += 1;
          courseAgg[p.courseId].pendingCount += 1;
        } else {
          failedOrExpiredCount += 1;
        }
      }

      const revenueByCourse: Record<
        string,
        {
          courseId: string;
          courseCode: string;
          courseTitle: string;
          totalRevenueIdr: number;
          courseRevenueIdr: number;
          certificateRevenueIdr: number;
          courseBuyersCount: number;
          certificateBuyersCount: number;
          pendingCount: number;
        }
      > = {};

      for (const [cid, agg] of Object.entries(courseAgg)) {
        revenueByCourse[cid] = {
          courseId: agg.courseId,
          courseCode: agg.courseCode,
          courseTitle: agg.courseTitle,
          totalRevenueIdr: agg.totalRevenueIdr,
          courseRevenueIdr: agg.courseRevenueIdr,
          certificateRevenueIdr: agg.certificateRevenueIdr,
          courseBuyersCount: agg.courseBuyers.size,
          certificateBuyersCount: agg.certificateBuyers.size,
          pendingCount: agg.pendingCount,
        };
      }

      const certificatesByCourse: Record<string, number> = {};
      for (const cert of Object.values(store.certificates)) {
        certificatesByCourse[cert.courseId] =
          (certificatesByCourse[cert.courseId] || 0) + 1;
      }

      res.json({
        summary: {
          totalRevenueIdr,
          courseRevenueIdr,
          certificateRevenueIdr,
          paidTransactionsCount,
          pendingTransactionsCount,
          failedOrExpiredCount,
          uniquePayingUsersCount: uniquePayingUsers.size,
          totalCertificatesIssued: Object.keys(store.certificates).length,
        },
        revenueByCourse,
        certificatesByCourse,
        channelBreakdown: Object.values(channelTotals).sort(
          (a, b) => b.totalAmountIdr - a.totalAmountIdr
        ),
        payments: allPayments.map((p) => ({
          externalId: p.externalId,
          xenditInvoiceId: p.xenditInvoiceId,
          invoiceUrl: p.invoiceUrl,
          userId: p.userId,
          userEmail: p.userEmail,
          userName: p.userName,
          courseId: p.courseId,
          courseCode: p.courseCode,
          courseTitle: p.courseTitle,
          paymentType: p.paymentType,
          amount: p.amount,
          status: p.status,
          paymentMethod: p.paymentMethod || '',
          paymentChannel: p.paymentChannel || '',
          createdAt: p.createdAt,
          paidAt: p.paidAt || '',
        })),
      });
    }
  );

  // Mount Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cendekia LMS server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
