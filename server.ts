import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

// Load local .env if present (never commits secrets)
try {
  const dotenv = await import('dotenv');
  dotenv.config();
} catch {
  // dotenv optional in production
}

type AccountRole = 'admin' | 'rep';

interface StoredAccount {
  username: string;
  displayName: string;
  territory: string;
  role: AccountRole;
  active: boolean;
  salt: string;
  passwordHash: string;
  lastLoginAt: string | null;
  updatedAt: string;
}

interface PublicAccount {
  username: string;
  displayName: string;
  territory: string;
  role: AccountRole;
  active: boolean;
  lastLoginAt: string | null;
  updatedAt: string;
}

interface SyncedBranding {
  companyName: string;
  logoDataUrl: string;
  logoMimeType: string;
  updatedAt: string;
  updatedBy: string;
}

interface SyncedProduct {
  id: string;
  name: string;
  molecule: string;
  therapeuticClass: string;
  summary: string;
  specialtyIds: string[];
  prescribingInfo: {
    indications: string;
    dosage: string;
    contraindications: string;
    adverseEvents: string;
    storage: string;
  };
  version: number;
  active: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SyncedSlideMeta {
  id: string;
  productId: string;
  sortOrder: number;
  title: string;
  sourceType: 'image' | 'pdf-page' | 'pptx-slide' | 'clinical-deck';
  originalFileName: string;
  mimeType: string;
  width: number;
  height: number;
  checksum: string;
  createdAt: string;
}

interface SyncedSlidePayload {
  id: string;
  productId: string;
  mimeType: string;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  checksum: string;
}

interface SyncedLibraryStore {
  version: string;
  notes: string;
  publishedAt: string | null;
  publishedBy: string | null;
  branding: SyncedBranding;
  products: SyncedProduct[];
  slides: SyncedSlideMeta[];
  slidePayloads: Record<string, SyncedSlidePayload>;
}

interface SessionPayload {
  jti: string;
  sub: string;
  role: AccountRole;
  iat: number;
  exp: number;
}

interface AuthedRequest extends Request {
  authSession?: SessionPayload;
}

const VALID_USERNAMES = ['Admin', 'MR1', 'MR2', 'MR3', 'MR4', 'MR5', 'MR6', 'MR7', 'MR8', 'MR9'] as const;
const VALID_SPECIALTIES = new Set(['CP', 'PEDIA', 'ENDO', 'DIABETO', 'CARDIO', 'GYN', 'GP']);
const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
const SAFE_VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const SAFE_SHA256_RE = /^[a-f0-9]{64}$/;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

function resolvePersistentDataDir(): string {
  const preferred = path.resolve(process.cwd(), '.team-data');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true, mode: 0o700 });
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    return path.resolve(os.tmpdir(), 'nysus-pharma-server-state');
  }
}

const DATA_DIR = resolvePersistentDataDir();
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const LIBRARY_FILE = path.resolve(DATA_DIR, 'library.json');

// Session signing key: reads process.env.SESSION_SECRET with ephemeral in-memory random fallback
const SESSION_SECRET =
  (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : null) ?? crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const revokedTokens = new Set<string>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function hashPasswordScrypt(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifyPasswordScrypt(password: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signSessionToken(username: string, role: AccountRole): string {
  const now = Date.now();
  const payload: SessionPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    sub: username,
    role,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.sub || !payload.role || !payload.jti || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function toPublicAccount(acc: StoredAccount): PublicAccount {
  return {
    username: acc.username,
    displayName: acc.displayName,
    territory: acc.territory,
    role: acc.role,
    active: acc.active,
    lastLoginAt: acc.lastLoginAt,
    updatedAt: acc.updatedAt,
  };
}

function defaultAccountMetadata(username: string): { displayName: string; territory: string; role: AccountRole } {
  if (username === 'Admin') {
    return {
      displayName: 'Administrator',
      territory: 'Head Office',
      role: 'admin',
    };
  }
  const num = username.replace(/^MR/i, '');
  return {
    displayName: `Medical Representative ${num}`,
    territory: `Territory ${num}`,
    role: 'rep',
  };
}

function loadAccounts(): Map<string, StoredAccount> {
  const map = new Map<string, StoredAccount>();
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) as StoredAccount[];
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && typeof item.username === 'string' && item.passwordHash && item.salt) {
            map.set(item.username.toLowerCase(), item);
          }
        }
      }
    }
  } catch {
    // Start clean if file cannot be read
  }

  // If ADMIN_PASSWORD is configured via environment secret, it always overrides/initializes Admin
  const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
  const envMrPass = process.env.MR_DEFAULT_PASSWORD?.trim();
  if (envAdminPass && envAdminPass.length >= 4) {
    const now = new Date().toISOString();
    const existingAdmin = map.get('admin');
    const hashed = hashPasswordScrypt(envAdminPass);
    map.set('admin', {
      username: 'Admin',
      displayName: existingAdmin?.displayName ?? 'Administrator',
      territory: existingAdmin?.territory ?? 'Head Office',
      role: 'admin',
      active: true,
      salt: hashed.salt,
      passwordHash: hashed.hash,
      lastLoginAt: existingAdmin?.lastLoginAt ?? null,
      updatedAt: now,
    });

    for (const uname of VALID_USERNAMES) {
      if (uname === 'Admin') continue;
      if (!map.has(uname.toLowerCase())) {
        const meta = defaultAccountMetadata(uname);
        const seedPass =
          envMrPass && envMrPass.length >= 4
            ? envMrPass
            : crypto.randomBytes(24).toString('hex');
        const mrHash = hashPasswordScrypt(seedPass);
        map.set(uname.toLowerCase(), {
          username: uname,
          displayName: meta.displayName,
          territory: meta.territory,
          role: 'rep',
          active: true,
          salt: mrHash.salt,
          passwordHash: mrHash.hash,
          lastLoginAt: null,
          updatedAt: now,
        });
      }
    }
  }

  return map;
}

function saveAccounts(accounts: Map<string, StoredAccount>): void {
  ensureDataDir();
  const ordered = VALID_USERNAMES.map((u) => accounts.get(u.toLowerCase())).filter(
    (a): a is StoredAccount => Boolean(a),
  );
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(ordered, null, 2), { mode: 0o600 });
}

function createDefaultLibraryStore(): SyncedLibraryStore {
  return {
    version: '1.0.0',
    notes: '',
    publishedAt: null,
    publishedBy: null,
    branding: {
      companyName: 'Pharma Detailing',
      logoDataUrl: '',
      logoMimeType: '',
      updatedAt: new Date().toISOString(),
      updatedBy: 'Admin',
    },
    products: [],
    slides: [],
    slidePayloads: {},
  };
}

function loadLibraryStore(): SyncedLibraryStore {
  try {
    if (fs.existsSync(LIBRARY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LIBRARY_FILE, 'utf8')) as SyncedLibraryStore;
      if (parsed && typeof parsed === 'object' && parsed.branding) {
        if (parsed.branding.companyName === 'NYSUS Pharma Detailing') {
          parsed.branding.companyName = 'Pharma Detailing';
        }
        return parsed;
      }
    }
  } catch {
    // Fallback to clean store
  }
  return createDefaultLibraryStore();
}

function saveLibraryStore(store: SyncedLibraryStore): void {
  ensureDataDir();
  fs.writeFileSync(LIBRARY_FILE, JSON.stringify(store), { mode: 0o600 });
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizeImageDataUrl(val: unknown, maxChars: number): string {
  if (typeof val !== 'string' || val.length === 0) return '';
  if (val.length > maxChars) return '';
  if (!SAFE_IMAGE_DATA_URL_RE.test(val)) return '';
  return val;
}

const accountsStore = loadAccounts();
let libraryStore = loadLibraryStore();

function isBootstrapped(): boolean {
  return accountsStore.has('admin');
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const account = accountsStore.get(session.sub.toLowerCase());
  if (!account || !account.active) {
    res.status(403).json({ error: 'Account is disabled or no longer active.' });
    return;
  }
  req.authSession = session;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authSession?.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required for this action.' });
      return;
    }
    next();
  });
}

function bumpPatchVersion(ver: string): string {
  const parts = ver.split('.').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return '1.0.1';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Strict JSON size limit for standard API routes
  const standardJson = express.json({ limit: '1mb' });
  const publishJson = express.json({ limit: '60mb' });

  // 1. Public Branding & Auth Status (no PII, no secrets)
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json({
      needsBootstrap: !isBootstrapped(),
      envManagedAdmin: Boolean(process.env.ADMIN_PASSWORD?.trim()),
      usernames: VALID_USERNAMES,
      branding: libraryStore.branding,
    });
  });

  app.get('/api/sync/branding', (_req: Request, res: Response) => {
    res.json({ branding: libraryStore.branding });
  });

  // 2. One-Time First-Run Bootstrap to initialize 1 Admin + 9 MR accounts with scrypt hashes
  app.post('/api/auth/bootstrap', standardJson, (req: Request, res: Response) => {
    if (isBootstrapped() || process.env.ADMIN_PASSWORD?.trim()) {
      res.status(409).json({
        error: 'Team accounts have already been initialized. Please sign in with your credentials.',
      });
      return;
    }

    const body = req.body as { adminPassword?: unknown; mrPassword?: unknown };
    const adminPassword = typeof body?.adminPassword === 'string' ? body.adminPassword.trim() : '';
    const mrPassword = typeof body?.mrPassword === 'string' ? body.mrPassword.trim() : '';

    if (adminPassword.length < 4 || adminPassword.length > 128) {
      res.status(400).json({ error: 'Admin password must be between 4 and 128 characters.' });
      return;
    }
    if (mrPassword.length < 4 || mrPassword.length > 128) {
      res.status(400).json({ error: 'MR team password must be between 4 and 128 characters.' });
      return;
    }

    const now = new Date().toISOString();
    for (const uname of VALID_USERNAMES) {
      const meta = defaultAccountMetadata(uname);
      const rawPass = uname === 'Admin' ? adminPassword : mrPassword;
      const hashed = hashPasswordScrypt(rawPass);
      accountsStore.set(uname.toLowerCase(), {
        username: uname,
        displayName: meta.displayName,
        territory: meta.territory,
        role: meta.role,
        active: true,
        salt: hashed.salt,
        passwordHash: hashed.hash,
        lastLoginAt: uname === 'Admin' ? now : null,
        updatedAt: now,
      });
    }
    saveAccounts(accountsStore);

    const adminAccount = accountsStore.get('admin')!;
    const token = signSessionToken(adminAccount.username, 'admin');
    res.status(201).json({
      token,
      user: toPublicAccount(adminAccount),
      accountsInitialized: VALID_USERNAMES.length,
    });
  });

  // 3. Login for Admin & MR1–MR9
  app.post('/api/auth/login', standardJson, (req: Request, res: Response) => {
    if (!isBootstrapped()) {
      res.status(409).json({
        error: 'Accounts have not been initialized yet. Complete the first-run setup first.',
        needsBootstrap: true,
      });
      return;
    }

    const body = req.body as { username?: unknown; password?: unknown };
    const rawUser = typeof body?.username === 'string' ? body.username.trim() : '';
    const rawPass = typeof body?.password === 'string' ? body.password : '';

    if (!rawUser || !rawPass || rawUser.length > 64 || rawPass.length > 128) {
      res.status(400).json({ error: 'Enter both username and password.' });
      return;
    }

    const clientKey = `${req.ip || 'local'}::${rawUser.toLowerCase()}`;
    const nowMs = Date.now();
    const attempt = loginAttempts.get(clientKey);
    if (attempt && attempt.resetAt > nowMs && attempt.count >= 15) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes and try again.' });
      return;
    }

    const account = accountsStore.get(rawUser.toLowerCase());
    const valid =
      Boolean(account) &&
      verifyPasswordScrypt(rawPass, account!.salt, account!.passwordHash);

    if (!account || !valid) {
      const nextCount = attempt && attempt.resetAt > nowMs ? attempt.count + 1 : 1;
      loginAttempts.set(clientKey, { count: nextCount, resetAt: nowMs + 5 * 60 * 1000 });
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    if (!account.active) {
      res.status(403).json({ error: 'This account has been deactivated by the Administrator.' });
      return;
    }

    loginAttempts.delete(clientKey);
    account.lastLoginAt = new Date().toISOString();
    saveAccounts(accountsStore);

    const token = signSessionToken(account.username, account.role);
    res.json({
      token,
      user: toPublicAccount(account),
    });
  });

  // 4. Current Session & Logout
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const account = accountsStore.get(req.authSession!.sub.toLowerCase());
    if (!account) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: toPublicAccount(account) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.authSession?.jti) {
      revokedTokens.add(req.authSession.jti);
    }
    res.json({ ok: true });
  });

  // 5. Admin Account Directory & Password/Status Management (1 Admin + 9 MRs)
  app.get('/api/accounts', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const list = VALID_USERNAMES.map((u) => accountsStore.get(u.toLowerCase()))
      .filter((a): a is StoredAccount => Boolean(a))
      .map(toPublicAccount);
    res.json({ accounts: list });
  });

  app.patch('/api/accounts/:username', requireAdmin, standardJson, (req: AuthedRequest, res: Response) => {
    const targetParam = String(req.params.username || '').trim().toLowerCase();
    const account = accountsStore.get(targetParam);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const body = req.body as {
      displayName?: unknown;
      territory?: unknown;
      active?: unknown;
      password?: unknown;
    };

    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      account.displayName = clampString(body.displayName, 80, account.displayName);
    }
    if (typeof body.territory === 'string') {
      account.territory = clampString(body.territory, 80, account.territory);
    }
    if (typeof body.active === 'boolean') {
      if (account.role === 'admin' && !body.active) {
        res.status(400).json({ error: 'The primary Admin account cannot be deactivated.' });
        return;
      }
      account.active = body.active;
    }
    if (typeof body.password === 'string' && body.password.trim().length > 0) {
      if (account.role === 'admin' && process.env.ADMIN_PASSWORD?.trim()) {
        res.status(400).json({
          error: 'Admin password is managed by the ADMIN_PASSWORD environment secret.',
        });
        return;
      }
      const nextPass = body.password.trim();
      if (nextPass.length < 4 || nextPass.length > 128) {
        res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
        return;
      }
      const hashed = hashPasswordScrypt(nextPass);
      account.salt = hashed.salt;
      account.passwordHash = hashed.hash;
    }

    account.updatedAt = new Date().toISOString();
    saveAccounts(accountsStore);
    res.json({ account: toPublicAccount(account) });
  });

  // 6. Team Sync Endpoints (Admin Publishes/Deletes/Brands -> MR1-MR9 Sync Incrementally)
  app.get('/api/sync/manifest', requireAuth, (_req: AuthedRequest, res: Response) => {
    const slideChecksums: Record<string, string> = {};
    for (const s of libraryStore.slides) {
      slideChecksums[s.id] = s.checksum;
    }
    res.json({
      hasPublishedLibrary: Boolean(libraryStore.publishedAt),
      version: libraryStore.version,
      notes: libraryStore.notes,
      publishedAt: libraryStore.publishedAt,
      publishedBy: libraryStore.publishedBy,
      productCount: libraryStore.products.length,
      slideCount: libraryStore.slides.length,
      slideChecksums,
      branding: libraryStore.branding,
    });
  });

  app.get('/api/sync/library', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({
      hasPublishedLibrary: Boolean(libraryStore.publishedAt),
      version: libraryStore.version,
      notes: libraryStore.notes,
      publishedAt: libraryStore.publishedAt,
      publishedBy: libraryStore.publishedBy,
      branding: libraryStore.branding,
      products: libraryStore.products,
      slides: libraryStore.slides,
    });
  });

  app.get('/api/sync/slides/:slideId', requireAuth, (req: AuthedRequest, res: Response) => {
    const slideId = String(req.params.slideId || '');
    if (!SAFE_ID_RE.test(slideId)) {
      res.status(400).json({ error: 'Invalid slide ID.' });
      return;
    }
    const payload = libraryStore.slidePayloads[slideId];
    if (!payload) {
      res.status(404).json({ error: 'Slide payload not found.' });
      return;
    }
    res.json({ payload });
  });

  app.post('/api/sync/branding', requireAdmin, standardJson, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      companyName?: unknown;
      logoDataUrl?: unknown;
      logoMimeType?: unknown;
    };

    const companyName = clampString(body?.companyName, 120, 'Pharma Detailing');
    const logoDataUrl = sanitizeImageDataUrl(body?.logoDataUrl, 450_000);
    const logoMimeType = logoDataUrl
      ? clampString(body?.logoMimeType, 80, 'image/png')
      : '';

    libraryStore.branding = {
      companyName,
      logoDataUrl,
      logoMimeType,
      updatedAt: new Date().toISOString(),
      updatedBy: req.authSession!.sub,
    };
    saveLibraryStore(libraryStore);

    res.json({
      success: true,
      branding: libraryStore.branding,
    });
  });

  app.post('/api/sync/publish', requireAdmin, publishJson, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      version?: unknown;
      notes?: unknown;
      branding?: { companyName?: unknown; logoDataUrl?: unknown; logoMimeType?: unknown };
      products?: unknown[];
      slides?: unknown[];
      slidePayloads?: Record<string, { mimeType?: unknown; imageDataUrl?: unknown; thumbnailDataUrl?: unknown; checksum?: unknown }>;
    };

    const version =
      typeof body?.version === 'string' && SAFE_VERSION_RE.test(body.version.trim())
        ? body.version.trim()
        : bumpPatchVersion(libraryStore.version);
    const notes = clampString(body?.notes, 500, `Published library release v${version}`);

    if (!Array.isArray(body?.products) || !Array.isArray(body?.slides)) {
      res.status(400).json({ error: 'Products and slides arrays are required.' });
      return;
    }

    const sanitizedProducts: SyncedProduct[] = [];
    const validProductIds = new Set<string>();
    for (const raw of body.products.slice(0, 500)) {
      const p = raw as Partial<SyncedProduct>;
      const id = typeof p?.id === 'string' && SAFE_ID_RE.test(p.id) ? p.id : '';
      if (!id) continue;
      const specs = Array.isArray(p.specialtyIds)
        ? p.specialtyIds.filter((s): s is string => typeof s === 'string' && VALID_SPECIALTIES.has(s)).slice(0, 7)
        : [];
      if (specs.length === 0) specs.push('CP');

      validProductIds.add(id);
      sanitizedProducts.push({
        id,
        name: clampString(p.name, 120, 'Unnamed Product'),
        molecule: clampString(p.molecule, 240, 'Pharmaceutical Formulation'),
        therapeuticClass: clampString(p.therapeuticClass, 160),
        summary: clampString(p.summary, 1000),
        specialtyIds: specs,
        prescribingInfo: {
          indications: clampString(p.prescribingInfo?.indications, 1500),
          dosage: clampString(p.prescribingInfo?.dosage, 1500),
          contraindications: clampString(p.prescribingInfo?.contraindications, 1500),
          adverseEvents: clampString(p.prescribingInfo?.adverseEvents, 1500),
          storage: clampString(p.prescribingInfo?.storage, 500),
        },
        version: Math.max(1, Number(p.version || 1)),
        active: p.active !== false,
        published: true,
        createdAt: clampString(p.createdAt, 64, new Date().toISOString()),
        updatedAt: new Date().toISOString(),
      });
    }

    const prevPayloads = libraryStore.slidePayloads;
    const incomingPayloads =
      body.slidePayloads && typeof body.slidePayloads === 'object' ? body.slidePayloads : {};
    const sanitizedSlides: SyncedSlideMeta[] = [];
    const nextPayloads: Record<string, SyncedSlidePayload> = {};
    let uploadedCount = 0;
    let reusedCount = 0;

    for (const raw of body.slides.slice(0, 2000)) {
      const s = raw as Partial<SyncedSlideMeta>;
      const id = typeof s?.id === 'string' && SAFE_ID_RE.test(s.id) ? s.id : '';
      const productId = typeof s?.productId === 'string' && validProductIds.has(s.productId) ? s.productId : '';
      const checksum = typeof s?.checksum === 'string' && SAFE_SHA256_RE.test(s.checksum) ? s.checksum : '';
      if (!id || !productId || !checksum) continue;

      const sourceType =
        s.sourceType === 'image' ||
        s.sourceType === 'pdf-page' ||
        s.sourceType === 'pptx-slide' ||
        s.sourceType === 'clinical-deck'
          ? s.sourceType
          : 'image';

      const incomingPayload = incomingPayloads[id];
      const existingPayload = prevPayloads[id];

      if (incomingPayload) {
        const imageDataUrl = sanitizeImageDataUrl(incomingPayload.imageDataUrl, 2_500_000);
        const thumbnailDataUrl = sanitizeImageDataUrl(incomingPayload.thumbnailDataUrl, 450_000) || imageDataUrl;
        if (!imageDataUrl) continue;
        nextPayloads[id] = {
          id,
          productId,
          mimeType: clampString(incomingPayload.mimeType, 80, 'image/webp'),
          imageDataUrl,
          thumbnailDataUrl,
          checksum,
        };
        uploadedCount += 1;
      } else if (existingPayload && existingPayload.checksum === checksum) {
        nextPayloads[id] = { ...existingPayload, productId };
        reusedCount += 1;
      } else {
        continue;
      }

      sanitizedSlides.push({
        id,
        productId,
        sortOrder: Math.max(0, Math.min(1000, Math.round(Number(s.sortOrder || 0)))),
        title: clampString(s.title, 180, 'Slide'),
        sourceType,
        originalFileName: clampString(s.originalFileName, 200, `${id}.webp`),
        mimeType: clampString(s.mimeType, 80, 'image/webp'),
        width: Math.max(1, Math.min(12000, Math.round(Number(s.width || 1920)))),
        height: Math.max(1, Math.min(12000, Math.round(Number(s.height || 1200)))),
        checksum,
        createdAt: clampString(s.createdAt, 64, new Date().toISOString()),
      });
    }

    const removedProducts = Math.max(
      0,
      libraryStore.products.filter((oldP) => !validProductIds.has(oldP.id)).length,
    );
    const activeSlideIds = new Set(sanitizedSlides.map((s) => s.id));
    const removedSlides = Math.max(
      0,
      libraryStore.slides.filter((oldS) => !activeSlideIds.has(oldS.id)).length,
    );

    const nextBranding: SyncedBranding = body.branding
      ? {
          companyName: clampString(
            body.branding.companyName,
            120,
            libraryStore.branding.companyName,
          ),
          logoDataUrl: sanitizeImageDataUrl(body.branding.logoDataUrl, 450_000),
          logoMimeType: sanitizeImageDataUrl(body.branding.logoDataUrl, 450_000)
            ? clampString(body.branding.logoMimeType, 80, 'image/png')
            : '',
          updatedAt: new Date().toISOString(),
          updatedBy: req.authSession!.sub,
        }
      : libraryStore.branding;

    libraryStore = {
      version,
      notes,
      publishedAt: new Date().toISOString(),
      publishedBy: req.authSession!.sub,
      branding: nextBranding,
      products: sanitizedProducts,
      slides: sanitizedSlides,
      slidePayloads: nextPayloads,
    };
    saveLibraryStore(libraryStore);

    res.json({
      success: true,
      version: libraryStore.version,
      productsPublished: sanitizedProducts.length,
      slidesUploaded: uploadedCount,
      slidesSkippedUnchanged: reusedCount,
      removedProducts,
      removedSlides,
      publishedAt: libraryStore.publishedAt,
      message: `Published v${libraryStore.version} to Team Sync Server (${sanitizedProducts.length} products, ${uploadedCount} uploaded, ${reusedCount} unchanged, ${removedProducts} deleted products & ${removedSlides} deleted slides cleaned up).`,
    });
  });

  app.delete('/api/sync/products/:productId', requireAdmin, (req: AuthedRequest, res: Response) => {
    const productId = String(req.params.productId || '');
    if (!SAFE_ID_RE.test(productId)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }

    const beforeCount = libraryStore.products.length;
    libraryStore.products = libraryStore.products.filter((p) => p.id !== productId);
    const removedSlideIds = libraryStore.slides
      .filter((s) => s.productId === productId)
      .map((s) => s.id);
    libraryStore.slides = libraryStore.slides.filter((s) => s.productId !== productId);
    for (const sid of removedSlideIds) {
      delete libraryStore.slidePayloads[sid];
    }

    if (libraryStore.products.length !== beforeCount) {
      libraryStore.version = bumpPatchVersion(libraryStore.version);
      libraryStore.publishedAt = new Date().toISOString();
      libraryStore.publishedBy = req.authSession!.sub;
      saveLibraryStore(libraryStore);
    }

    res.json({
      success: true,
      version: libraryStore.version,
      removedSlides: removedSlideIds.length,
    });
  });

  // 7. Vite Dev Middleware / Static Production Assets
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Pharma Detailing server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
