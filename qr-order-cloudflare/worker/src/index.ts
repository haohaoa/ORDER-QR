/**
 * OrderQR — Cloudflare Workers + D1 (SQLite) Backend
 * - Nhanh gấp 10–20 lần Google Apps Script (0.05–0.2s)
 * - Thông báo đẩy Web Push (PWA) trực tiếp tới điện thoại kể cả khi tắt màn hình (không cần Telegram)
 * - Khóa giá & số lượng phía server, chống hủy nhầm bàn còn đơn khác, chống spam 60s
 * - Hỗ trợ lưu ảnh trực tiếp trên D1 (0đ) hoặc ImgBB / Cloudflare R2 (tùy chọn)
 */

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}
interface R2Bucket {
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}
interface Env {
  DB: D1Database;
  MEDIA_BUCKET?: R2Bucket;
  AUTH_SALT?: string;
  PUBLIC_APP_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  IMGBB_API_KEY?: string;
  MEDIA_PUBLIC_URL?: string;
}
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
interface ScheduledEvent {
  cron: string;
  scheduledTime: number;
}

type JsonObj = Record<string, unknown>;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1;
  return String(v ?? '').toLowerCase() === 'true' || String(v ?? '') === '1';
}

function formatVnd(n: unknown): string {
  return String(Math.round(Number(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}

function todayVnStr(): string {
  const vn = new Date(Date.now() + 7 * 3600000);
  return vn.toISOString().slice(0, 10);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPassword(env: Env, password: string): Promise<string> {
  const salt = env.AUTH_SALT || 'ORDER_QR_CF_SALT_V1';
  return sha256Hex(`${salt}::${password}`);
}

const DEFAULT_STORE_ID = 'store_default';
let mtSchemaReady = false;

async function ensureMultiTenantSchema(env: Env): Promise<void> {
  if (mtSchemaReady) return;
  try {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS Stores (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        ownerName TEXT DEFAULT '',
        ownerPhone TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        plan TEXT NOT NULL DEFAULT 'free',
        expiresAt TEXT DEFAULT '',
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      )`
    ).run();
    await ensurePushTable(env);
    const alterStmts = [
      "ALTER TABLE Stores ADD COLUMN featuresJson TEXT DEFAULT ''",
      "ALTER TABLE Stores ADD COLUMN workflowPreset TEXT DEFAULT 'standard'",
      "ALTER TABLE Users ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      'ALTER TABLE Users ADD COLUMN isSuperAdmin INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE Users ADD COLUMN isOnShift INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE Users ADD COLUMN hourlyRate REAL NOT NULL DEFAULT 0',
      "ALTER TABLE Users ADD COLUMN lastCheckInAt TEXT DEFAULT ''",
      "ALTER TABLE Users ADD COLUMN outOfRangeSince TEXT DEFAULT ''",
      "ALTER TABLE Users ADD COLUMN lastInRangeAt TEXT DEFAULT ''",
      "ALTER TABLE Tables ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE MenuCategories ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE MenuItems ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE Workflows ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE Orders ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE Documents ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE Announcements ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE AuditLogs ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
      "ALTER TABLE PushSubscriptions ADD COLUMN storeId TEXT NOT NULL DEFAULT 'store_default'",
    ];
    for (const sql of alterStmts) {
      await env.DB.prepare(sql).run().catch(() => null);
    }
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS AttendanceLogs (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL,
        storeId TEXT NOT NULL,
        checkInAt TEXT NOT NULL,
        checkOutAt TEXT DEFAULT '',
        durationMinutes INTEGER NOT NULL DEFAULT 0,
        hourlyRate REAL NOT NULL DEFAULT 0,
        earnedAmount REAL NOT NULL DEFAULT 0,
        note TEXT DEFAULT '',
        updatedAt TEXT NOT NULL
      )`
    ).run();
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS PayrollRecords (
        id TEXT PRIMARY KEY,
        storeId TEXT NOT NULL,
        userId TEXT NOT NULL,
        month TEXT NOT NULL,
        baseAmount REAL NOT NULL DEFAULT 0,
        bonus REAL NOT NULL DEFAULT 0,
        deduction REAL NOT NULL DEFAULT 0,
        finalAmount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'paid',
        paidAt TEXT DEFAULT '',
        note TEXT DEFAULT '',
        updatedAt TEXT NOT NULL,
        UNIQUE(storeId, userId, month)
      )`
    ).run();
    const now = nowIso();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO Stores (id, slug, name, ownerName, ownerPhone, status, plan, expiresAt, createdAt, updatedAt) VALUES (?, 'default', 'OrderQR Bistro', 'Chủ hệ thống', '', 'active', 'pro', '', ?, ?)"
    )
      .bind(DEFAULT_STORE_ID, now, now)
      .run();
    // Đảm bảo tài khoản admin gốc luôn là Super Admin
    await env.DB.prepare("UPDATE Users SET isSuperAdmin = 1 WHERE lower(email) = 'admin'").run().catch(() => null);
    mtSchemaReady = true;
  } catch {
    // ignore migration hiccups, retry next request
  }
}

function storeKey(storeId: string, key: string): string {
  return !storeId || storeId === DEFAULT_STORE_ID ? key : `s_${storeId}::${key}`;
}

interface StoreGpsConfig {
  enabled: boolean;
  lat: number;
  lng: number;
  radius: number;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getStoreGpsSettings(env: Env, storeId: string): Promise<StoreGpsConfig> {
  const keys = [
    storeKey(storeId, 'gpsEnabled'),
    storeKey(storeId, 'gpsLat'),
    storeKey(storeId, 'gpsLng'),
    storeKey(storeId, 'gpsRadius'),
  ];
  const { results } = await env.DB.prepare(
    'SELECT key, value FROM Settings WHERE key IN (?, ?, ?, ?)'
  )
    .bind(...keys)
    .all<{ key: string; value: string }>()
    .catch(() => ({ results: [] as { key: string; value: string }[] }));
  const map = new Map(results.map((r) => [r.key, r.value]));
  const lat = Number(map.get(keys[1]) ?? NaN);
  const lng = Number(map.get(keys[2]) ?? NaN);
  const rawRadius = Number(map.get(keys[3]) ?? 150);
  const radius = Number.isFinite(rawRadius) ? Math.min(1000, Math.max(50, Math.round(rawRadius))) : 150;
  const validCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
  const enabled = map.get(keys[0]) === '1' && validCoords;
  return {
    enabled,
    lat: validCoords ? lat : 0,
    lng: validCoords ? lng : 0,
    radius,
  };
}

async function resolvePublicStore(env: Env, payload: JsonObj): Promise<{ ok: true; storeId: string; store: JsonObj } | { ok: false; error: string }> {
  const slug = String(payload.storeSlug || payload.store || '').trim().toLowerCase();
  const explicitId = String(payload.storeId || '').trim();
  let store: JsonObj | null = null;
  if (explicitId) {
    store = await env.DB.prepare('SELECT * FROM Stores WHERE id = ? LIMIT 1').bind(explicitId).first<JsonObj>();
  } else if (slug && slug !== 'default') {
    store = await env.DB.prepare('SELECT * FROM Stores WHERE lower(slug) = ? LIMIT 1').bind(slug).first<JsonObj>();
  } else {
    store = await env.DB.prepare('SELECT * FROM Stores WHERE id = ? LIMIT 1').bind(DEFAULT_STORE_ID).first<JsonObj>();
  }
  if (!store) return { ok: false, error: 'Không tìm thấy quán này. Vui lòng kiểm tra lại mã QR.' };
  if (String(store.status || 'active') !== 'active') return { ok: false, error: `Quán "${String(store.name)}" hiện đang tạm ngưng hoạt động.` };
  if (store.expiresAt && new Date(String(store.expiresAt)).getTime() < Date.now()) {
    return { ok: false, error: `Gói sử dụng của quán "${String(store.name)}" đã hết hạn.` };
  }
  return { ok: true, storeId: String(store.id), store };
}

/* ============================================================
 * SETTINGS & HELPERS
 * ============================================================ */

async function getSetting(env: Env, key: string): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM Settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row ? String(row.value || '') : '';
}

async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
  )
    .bind(key, value, nowIso())
    .run();
}

async function getStoreConfig(env: Env, storeId = DEFAULT_STORE_ID): Promise<JsonObj> {
  const storeRow = await env.DB.prepare('SELECT name, slug FROM Stores WHERE id = ?').bind(storeId).first<{ name: string; slug: string }>().catch(() => null);
  const { results } = await env.DB.prepare('SELECT key, value FROM Settings').all<{ key: string; value: string }>();
  const prefix = `s_${storeId}::`;
  const cfg: JsonObj = {
    storeId,
    storeSlug: storeRow?.slug || 'default',
    storeName: storeRow?.name || 'OrderQR Bistro',
    tagline: 'Gọi món nhanh bằng mã QR',
    currency: 'VND',
    dailyReportHour: 22,
    slaCheckMinutes: 15,
    skipEmptyReports: true,
    bankCode: '',
    bankAccountNo: '',
    bankAccountName: '',
    holidays: [] as string[],
  };
  for (const r of results) {
    let k = '';
    if (storeId === DEFAULT_STORE_ID) {
      if (r.key.startsWith('s_') || r.key.startsWith('usage_req_') || r.key.startsWith('tg_') || r.key === 'TELEGRAM_BOT_TOKEN' || r.key === 'telegramBotUsername' || r.key === 'ordersVersion' || r.key === 'ordersLastType' || r.key === 'ordersLastMsg') continue;
      k = r.key;
    } else {
      if (!r.key.startsWith(prefix)) continue;
      k = r.key.slice(prefix.length);
      if (k === 'ordersVersion' || k === 'ordersLastType' || k === 'ordersLastMsg') continue;
    }
    if (k === 'dailyReportHour' || k === 'slaCheckMinutes') cfg[k] = Number(r.value || 0);
    else if (k === 'skipEmptyReports') cfg[k] = toBool(r.value);
    else cfg[k] = r.value;
  }
  const hols = await env.DB.prepare('SELECT holidayDate FROM Holidays').all<{ holidayDate: string }>().catch(() => ({ results: [] }));
  cfg.holidays = hols.results.map((h) => String(h.holidayDate));
  return cfg;
}

async function bumpOrdersVersion(env: Env, eventType: string, message: string, storeId = DEFAULT_STORE_ID): Promise<void> {
  const ver = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind(storeKey(storeId, 'ordersVersion'), ver, nowIso()),
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind(storeKey(storeId, 'ordersLastType'), eventType, nowIso()),
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind(storeKey(storeId, 'ordersLastMsg'), message, nowIso()),
  ]);
}

async function logAudit(
  env: Env,
  actor: { email?: string; fullName?: string; storeId?: string } | null,
  eventType: string,
  targetType: string,
  targetId: string,
  summary: string,
  detailNote = '',
  storeId?: string
): Promise<void> {
  try {
    const resolvedStoreId = storeId || actor?.storeId || DEFAULT_STORE_ID;
    await env.DB.prepare(
      'INSERT INTO AuditLogs (id, timestamp, actorEmail, actorName, eventType, targetType, targetId, summary, detailNote, storeId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        makeId('aud'),
        nowIso(),
        actor?.email || 'system',
        actor?.fullName || 'System',
        eventType,
        targetType,
        targetId,
        summary,
        detailNote,
        resolvedStoreId
      )
      .run();
  } catch {
    // ignore audit errors
  }
}

async function ensureDefaultAdmin(env: Env): Promise<void> {
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM Users').first<{ c: number }>();
  if (cnt && Number(cnt.c) > 0) return;
  const now = nowIso();
  const id = makeId('usr');
  const hash = await hashPassword(env, '123456');
  await env.DB.batch([
    env.DB.prepare(
      'INSERT OR IGNORE INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, storeId, isSuperAdmin, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 1, ?, ?)'
    ).bind(id, 'admin', 'Chủ hệ thống (Admin)', 'Quản trị hệ thống', hash, 'active', 'manager', DEFAULT_STORE_ID, now, now),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'receive'),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'kitchen'),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'payment'),
  ]);
}

/* ============================================================
 * HYDRATION HELPERS (USERS / MENU / WORKFLOWS / ORDERS)
 * ============================================================ */

const DEFAULT_STORE_FEATURES = ['tables', 'orders', 'menu', 'accounts', 'payroll', 'notifications', 'backup', 'audit'];

function parseStoreFeatures(raw: unknown): string[] {
  if (!raw) return [...DEFAULT_STORE_FEATURES];
  if (Array.isArray(raw)) return raw.map((x) => String(x));
  try {
    const parsed = JSON.parse(String(raw));
    if (Array.isArray(parsed)) return parsed.map((x) => String(x));
  } catch {
    // ignore
  }
  return [...DEFAULT_STORE_FEATURES];
}

function getPresetSteps(preset: string): { id: string; name: string; order: number; sla: number }[] {
  if (preset === 'lean') {
    return [
      { id: 'kitchen', name: 'Bếp / Pha chế', order: 1, sla: 15 },
    ];
  }
  if (preset === 'full') {
    return [
      { id: 'receive', name: 'Xác nhận đơn', order: 1, sla: 5 },
      { id: 'kitchen', name: 'Bếp / Pha chế', order: 2, sla: 15 },
      { id: 'serve', name: 'Phục vụ', order: 3, sla: 10 },
      { id: 'payment', name: 'Thanh toán', order: 4, sla: 10 },
    ];
  }
  // 'standard' (mặc định)
  return [
    { id: 'receive', name: 'Xác nhận đơn', order: 1, sla: 5 },
    { id: 'kitchen', name: 'Bếp / Pha chế', order: 2, sla: 15 },
    { id: 'payment', name: 'Thanh toán', order: 3, sla: 10 },
  ];
}

interface HydratedUser {
  id: string;
  email: string;
  fullName: string;
  department: string;
  status: string;
  rolePreset: string;
  storeId: string;
  isSuperAdmin: boolean;
  storeFeatures?: string[];
  storeWorkflowPreset?: string;
  isOnShift: boolean;
  hourlyRate: number;
  lastCheckInAt: string;
  outOfRangeSince: string;
  storeGps?: StoreGpsConfig;
  permissions: { steps: string[]; manageGeneral: boolean; adminAccounts: boolean };
  createdAt: string;
  updatedAt: string;
}

async function hydrateUser(env: Env, u: JsonObj): Promise<HydratedUser> {
  const storeId = String(u.storeId || DEFAULT_STORE_ID);
  const isSuperAdmin = toBool(u.isSuperAdmin) || String(u.email).toLowerCase() === 'admin';
  const [{ results }, storeRow, storeGps] = await Promise.all([
    env.DB.prepare('SELECT stepId FROM UserStepPermissions WHERE userId = ?').bind(String(u.id)).all<{ stepId: string }>(),
    isSuperAdmin
      ? Promise.resolve(null)
      : env.DB.prepare('SELECT featuresJson, workflowPreset FROM Stores WHERE id = ?').bind(storeId).first<{ featuresJson: string; workflowPreset: string }>().catch(() => null),
    getStoreGpsSettings(env, storeId),
  ]);
  return {
    id: String(u.id),
    email: String(u.email),
    fullName: String(u.fullName),
    department: String(u.department || ''),
    status: String(u.status || 'active'),
    rolePreset: String(u.rolePreset || 'kitchen'),
    storeId,
    isSuperAdmin,
    storeFeatures: isSuperAdmin ? [...DEFAULT_STORE_FEATURES, 'workflows', 'documents', 'quota', 'stores'] : parseStoreFeatures(storeRow?.featuresJson),
    storeWorkflowPreset: storeRow?.workflowPreset || 'standard',
    isOnShift: toBool(u.isOnShift),
    hourlyRate: Math.max(0, Number(u.hourlyRate || 0)),
    lastCheckInAt: String(u.lastCheckInAt || ''),
    outOfRangeSince: String(u.outOfRangeSince || ''),
    storeGps,
    permissions: {
      steps: results.map((r) => String(r.stepId)),
      manageGeneral: toBool(u.permManageGeneral),
      adminAccounts: toBool(u.permAdminAccounts),
    },
    createdAt: String(u.createdAt || ''),
    updatedAt: String(u.updatedAt || ''),
  };
}

async function getAllUsersHydrated(env: Env, storeId = DEFAULT_STORE_ID): Promise<HydratedUser[]> {
  const [usersRes, stepsRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM Users WHERE storeId = ? ORDER BY createdAt ASC').bind(storeId).all<JsonObj>(),
    env.DB.prepare('SELECT userId, stepId FROM UserStepPermissions').all<{ userId: string; stepId: string }>(),
  ]);
  const stepMap = new Map<string, string[]>();
  for (const r of stepsRes.results) {
    const k = String(r.userId);
    if (!stepMap.has(k)) stepMap.set(k, []);
    stepMap.get(k)!.push(String(r.stepId));
  }
  return usersRes.results.map((u) => ({
    id: String(u.id),
    email: String(u.email),
    fullName: String(u.fullName),
    department: String(u.department || ''),
    status: String(u.status || 'active'),
    rolePreset: String(u.rolePreset || 'kitchen'),
    storeId: String(u.storeId || DEFAULT_STORE_ID),
    isSuperAdmin: toBool(u.isSuperAdmin) || String(u.email).toLowerCase() === 'admin',
    isOnShift: toBool(u.isOnShift),
    hourlyRate: Math.max(0, Number(u.hourlyRate || 0)),
    lastCheckInAt: String(u.lastCheckInAt || ''),
    outOfRangeSince: String(u.outOfRangeSince || ''),
    permissions: {
      steps: stepMap.get(String(u.id)) || [],
      manageGeneral: toBool(u.permManageGeneral),
      adminAccounts: toBool(u.permAdminAccounts),
    },
    createdAt: String(u.createdAt || ''),
    updatedAt: String(u.updatedAt || ''),
  }));
}

async function getSessionUser(env: Env, token: string): Promise<HydratedUser | null> {
  if (!token) return null;
  const s = await env.DB.prepare('SELECT userId, expiresAt FROM Sessions WHERE token = ?')
    .bind(token)
    .first<{ userId: string; expiresAt: string }>();
  if (!s) return null;
  if (s.expiresAt && s.expiresAt !== 'never' && new Date(s.expiresAt).getTime() < Date.now()) return null;
  const u = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(s.userId).first<JsonObj>();
  if (!u || String(u.status || 'active') !== 'active') return null;
  return hydrateUser(env, u);
}

async function getAllMenuHydrated(env: Env, storeId = DEFAULT_STORE_ID): Promise<JsonObj[]> {
  const [itemsRes, imgsRes, grpRes, chRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM MenuItems WHERE storeId = ? ORDER BY category, name').bind(storeId).all<JsonObj>(),
    env.DB.prepare('SELECT * FROM MenuItemImages ORDER BY sortOrder ASC').all<JsonObj>(),
    env.DB.prepare('SELECT * FROM MenuOptionGroups ORDER BY sortOrder ASC').all<JsonObj>(),
    env.DB.prepare('SELECT * FROM MenuOptionChoices ORDER BY sortOrder ASC').all<JsonObj>(),
  ]);

  const imgMap = new Map<string, string[]>();
  for (const im of imgsRes.results) {
    const k = String(im.menuItemId);
    if (!imgMap.has(k)) imgMap.set(k, []);
    if (im.imageUrl) imgMap.get(k)!.push(String(im.imageUrl));
  }
  const chMap = new Map<string, { label: string; extraPrice: number }[]>();
  for (const c of chRes.results) {
    const k = String(c.groupId);
    if (!chMap.has(k)) chMap.set(k, []);
    chMap.get(k)!.push({ label: String(c.label), extraPrice: Number(c.extraPrice || 0) });
  }
  const grpMap = new Map<string, JsonObj[]>();
  for (const g of grpRes.results) {
    const k = String(g.menuItemId);
    if (!grpMap.has(k)) grpMap.set(k, []);
    grpMap.get(k)!.push({ name: String(g.name), type: String(g.type || 'single'), choices: chMap.get(String(g.id)) || [] });
  }

  return itemsRes.results.map((m) => {
    const imgs = imgMap.get(String(m.id)) || (m.imageUrl ? [String(m.imageUrl)] : []);
    return {
      id: String(m.id),
      name: String(m.name),
      category: String(m.category),
      price: Number(m.price || 0),
      description: String(m.description || ''),
      imageUrl: imgs[0] || String(m.imageUrl || ''),
      images: imgs,
      available: toBool(m.available),
      featured: toBool(m.featured),
      options: grpMap.get(String(m.id)) || [],
      updatedAt: String(m.updatedAt || ''),
    };
  });
}

async function getAllWorkflowsHydrated(env: Env, storeId = DEFAULT_STORE_ID): Promise<JsonObj[]> {
  const [wfRes, stRes, chRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM Workflows WHERE storeId = ? ORDER BY isDefault DESC, name ASC').bind(storeId).all<JsonObj>(),
    env.DB.prepare('SELECT * FROM WorkflowSteps ORDER BY stepOrder ASC').all<JsonObj>(),
    env.DB.prepare('SELECT * FROM WorkflowStepChecklists ORDER BY sortOrder ASC').all<JsonObj>(),
  ]);
  const chMap = new Map<string, string[]>();
  for (const c of chRes.results) {
    const k = String(c.workflowStepId);
    if (!chMap.has(k)) chMap.set(k, []);
    chMap.get(k)!.push(String(c.label));
  }
  const stMap = new Map<string, JsonObj[]>();
  for (const s of stRes.results) {
    const k = String(s.workflowId);
    if (!stMap.has(k)) stMap.set(k, []);
    stMap.get(k)!.push({
      id: String(s.stepId),
      name: String(s.name),
      order: Number(s.stepOrder || 1),
      enabled: toBool(s.enabled),
      slaMinutes: Number(s.slaMinutes || 10),
      checklist: chMap.get(String(s.id)) || [],
    });
  }
  return wfRes.results.map((w) => ({
    id: String(w.id),
    name: String(w.name),
    orderType: String(w.orderType || 'dine_in'),
    active: toBool(w.active),
    isDefault: toBool(w.isDefault),
    steps: stMap.get(String(w.id)) || [],
    updatedAt: String(w.updatedAt || ''),
  }));
}

async function hydrateOrdersList(env: Env, orders: JsonObj[]): Promise<JsonObj[]> {
  if (!orders.length) return [];
  const ids = orders.map((o) => String(o.id));
  const ph = ids.map(() => '?').join(',');
  const [itRes, hRes, cRes, iRes] = await Promise.all([
    env.DB.prepare(`SELECT * FROM OrderItems WHERE orderId IN (${ph})`).bind(...ids).all<JsonObj>(),
    env.DB.prepare(`SELECT * FROM OrderStepHistory WHERE orderId IN (${ph}) ORDER BY actedAt ASC`).bind(...ids).all<JsonObj>(),
    env.DB.prepare(`SELECT * FROM OrderChecklistStates WHERE orderId IN (${ph})`).bind(...ids).all<JsonObj>(),
    env.DB.prepare(`SELECT * FROM OrderIssues WHERE orderId IN (${ph}) ORDER BY reportedAt ASC`).bind(...ids).all<JsonObj>(),
  ]);

  const group = (rows: JsonObj[]) => {
    const m = new Map<string, JsonObj[]>();
    for (const r of rows) {
      const k = String(r.orderId);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return m;
  };
  const itM = group(itRes.results);
  const hM = group(hRes.results);
  const cM = group(cRes.results);
  const iM = group(iRes.results);

  return orders.map((o) => {
    const id = String(o.id);
    const checklist: Record<string, boolean> = {};
    for (const c of cM.get(id) || []) checklist[String(c.stepKey)] = toBool(c.checked);
    return {
      id,
      orderCode: String(o.orderCode),
      tableId: String(o.tableId || ''),
      tableName: String(o.tableName || ''),
      orderType: String(o.orderType || 'dine_in'),
      guestName: String(o.guestName || 'Khách QR'),
      note: String(o.note || ''),
      subtotal: Number(o.subtotal || 0),
      discount: Number(o.discount || 0),
      total: Number(o.total || 0),
      status: String(o.status),
      paymentStatus: String(o.paymentStatus),
      paymentMethod: String(o.paymentMethod || ''),
      currentStepId: String(o.currentStepId),
      workflowId: String(o.workflowId || ''),
      createdBy: String(o.createdBy || ''),
      createdAt: String(o.createdAt),
      updatedAt: String(o.updatedAt),
      items: (itM.get(id) || []).map((it) => ({
        menuItemId: String(it.menuItemId || ''),
        name: String(it.name),
        unitPrice: Number(it.unitPrice || 0),
        quantity: Number(it.quantity || 1),
        selectedOptions: it.selectedOptionsText ? String(it.selectedOptionsText).split(' | ').filter(Boolean) : [],
        note: String(it.note || ''),
      })),
      stepHistory: (hM.get(id) || []).map((h) => ({
        stepId: String(h.stepId || ''),
        nextStepId: String(h.nextStepId || ''),
        action: String(h.action),
        by: String(h.actorName || ''),
        at: String(h.actedAt),
        note: String(h.note || ''),
      })),
      checklist,
      issues: (iM.get(id) || []).map((is) => ({
        id: String(is.id),
        stepId: String(is.stepId || ''),
        type: String(is.type || 'other'),
        message: String(is.message),
        by: String(is.reportedBy || ''),
        at: String(is.reportedAt),
      })),
    };
  });
}

async function getActiveOrdersHydrated(env: Env, storeId = DEFAULT_STORE_ID): Promise<JsonObj[]> {
  const today = todayVnStr();
  const { results } = await env.DB.prepare(
    "SELECT * FROM Orders WHERE storeId = ? AND (status = 'processing' OR (status != 'cancelled' AND paymentStatus != 'paid') OR substr(createdAt, 1, 10) >= ?) ORDER BY createdAt DESC LIMIT 500"
  )
    .bind(storeId, today)
    .all<JsonObj>();
  return hydrateOrdersList(env, results);
}

async function getAllOrdersHydrated(env: Env, storeId = DEFAULT_STORE_ID): Promise<JsonObj[]> {
  const { results } = await env.DB.prepare('SELECT * FROM Orders WHERE storeId = ? ORDER BY createdAt DESC LIMIT 2000')
    .bind(storeId)
    .all<JsonObj>();
  return hydrateOrdersList(env, results);
}

async function getOrderHydratedById(env: Env, id: string): Promise<JsonObj | null> {
  const o = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(id).first<JsonObj>();
  if (!o) return null;
  const list = await hydrateOrdersList(env, [o]);
  return list[0] || null;
}

/* ============================================================
 * WEB PUSH NOTIFICATIONS (RFC 8291 aes128gcm + RFC 8292 VAPID)
 * Chạy 100% bằng Web Crypto API gốc của Cloudflare Workers (0 thư viện ngoài)
 * ============================================================ */

async function ensurePushTable(env: Env): Promise<void> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS PushSubscriptions (
      endpoint TEXT PRIMARY KEY,
      userId TEXT DEFAULT '',
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      deviceLabel TEXT DEFAULT '',
      notifyNewOrder INTEGER NOT NULL DEFAULT 1,
      notifyStep INTEGER NOT NULL DEFAULT 1,
      notifyIssue INTEGER NOT NULL DEFAULT 1,
      notifyReport INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    )`
  ).run();
}

function b64uEncode(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64uDecode(str: string): Uint8Array {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, data as BufferSource);
  return new Uint8Array(sig);
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const input = concatBytes(info, new Uint8Array([1]));
  const okm = await hmacSha256(prk, input);
  return okm.slice(0, length);
}

async function createVapidJwt(env: Env, endpoint: string): Promise<string> {
  const pubRaw = b64uDecode(env.VAPID_PUBLIC_KEY || '');
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) throw new Error('VAPID_PUBLIC_KEY không hợp lệ.');
  const x = b64uEncode(pubRaw.slice(1, 33));
  const y = b64uEncode(pubRaw.slice(33, 65));
  const jwk: JsonWebKey = { kty: 'EC', crv: 'P-256', x, y, d: env.VAPID_PRIVATE_KEY || '', ext: true };
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const header = b64uEncode(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64uEncode(
    new TextEncoder().encode(JSON.stringify({ aud: origin, exp, sub: env.VAPID_SUBJECT || 'https://orderqr-web.pages.dev' }))
  );
  const unsigned = `${header}.${payload}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(unsigned)
  );
  return `${unsigned}.${b64uEncode(new Uint8Array(sigBuf))}`;
}

async function encryptWebPushPayload(p256dh: string, auth: string, payloadObj: unknown): Promise<Uint8Array> {
  const uaPublic = b64uDecode(p256dh);
  const authSecret = b64uDecode(auth);
  const localKeys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', localKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, localKeys.privateKey, 256));

  const enc = new TextEncoder();
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, enc.encode('Content-Encoding: nonce\0'), 12);

  const plain = concatBytes(enc.encode(JSON.stringify(payloadObj)), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek as BufferSource, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource, tagLength: 128 }, aesKey, plain as BufferSource));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const idlen = new Uint8Array([asPublic.length]);
  return concatBytes(salt, rs, idlen, asPublic, cipher);
}

interface PushSubRow {
  endpoint: string;
  userId: string;
  storeId?: string;
  p256dh: string;
  auth: string;
  deviceLabel: string;
  notifyNewOrder: number;
  notifyStep: number;
  notifyIssue: number;
  notifyReport: number;
  createdAt: string;
  updatedAt: string;
}

async function sendSingleWebPush(
  env: Env,
  sub: PushSubRow,
  payloadObj: { title: string; body: string; tag?: string; url?: string }
): Promise<{ ok: boolean; status?: number; error?: string }> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { ok: false, error: 'Server thiếu VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY.' };
  }
  try {
    const jwt = await createVapidJwt(env, sub.endpoint);
    const body = await encryptWebPushPayload(sub.p256dh, sub.auth, payloadObj);
    const resp = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high',
      },
      body: body as BodyInit,
    });
    if (resp.status === 404 || resp.status === 410) {
      await env.DB.prepare('DELETE FROM PushSubscriptions WHERE endpoint = ?').bind(sub.endpoint).run().catch(() => null);
      return { ok: false, status: resp.status, error: `Thiết bị đã hết hạn hoặc gỡ quyền (${resp.status}).` };
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: `Push server trả ${resp.status}: ${errText.slice(0, 140) || resp.statusText}` };
    }
    return { ok: true, status: resp.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function broadcastWebPush(
  env: Env,
  kind: 'new_order' | 'step' | 'issue' | 'report',
  payloadObj: { title: string; body: string; tag?: string; url?: string },
  requiredStepId?: string,
  storeId = DEFAULT_STORE_ID,
  managersOnly = false
): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  await ensurePushTable(env);
  const { results } = await env.DB.prepare('SELECT * FROM PushSubscriptions WHERE storeId = ?')
    .bind(storeId)
    .all<PushSubRow>();
  if (!results.length) return 0;

  let usersMap: Map<string, HydratedUser> | null = null;
  if (kind !== 'report' || managersOnly) {
    const users = await getAllUsersHydrated(env, storeId);
    usersMap = new Map(users.map((u) => [u.id, u]));
  }

  const targets = results.filter((sub) => {
    if (kind === 'new_order' && !toBool(sub.notifyNewOrder)) return false;
    if (kind === 'step' && !toBool(sub.notifyStep)) return false;
    if (kind === 'issue' && !toBool(sub.notifyIssue)) return false;
    if (kind === 'report' && !toBool(sub.notifyReport)) return false;
    if (sub.userId && usersMap) {
      const u = usersMap.get(sub.userId);
      if (!u || u.status !== 'active') return false;
      const isManager = u.permissions.manageGeneral || u.permissions.adminAccounts || u.isSuperAdmin;
      if (managersOnly && !isManager) return false;
      // Nhân viên (không phải chủ quán/quản lý): CHỈ nhận thông báo đẩy khi ĐÃ CHECK-IN VÀO CA (isOnShift = true)!
      if (!isManager && !u.isOnShift) return false;
      if (requiredStepId) {
        return isManager || u.permissions.steps.includes(requiredStepId);
      }
    } else if (managersOnly) {
      return false;
    }
    return true;
  });

  if (!targets.length) return 0;
  const settled = await Promise.all(targets.map((s) => sendSingleWebPush(env, s, payloadObj)));
  return settled.filter((r) => r.ok).length;
}

async function performAutoCheckOut(
  env: Env,
  userRow: JsonObj,
  reasonNote = 'Tự động kết thúc ca (rời khỏi vị trí quán quá 15 phút)',
  effectiveOutIso?: string
): Promise<{ durationMinutes: number; earnedAmount: number; checkOutAt: string }> {
  const now = nowIso();
  const nowMs = new Date(now).getTime();
  const userId = String(userRow.id);
  const storeId = String(userRow.storeId || DEFAULT_STORE_ID);
  const fullName = String(userRow.fullName || 'Nhân viên');
  const email = String(userRow.email || '');
  const openRow = await env.DB.prepare(
    "SELECT * FROM AttendanceLogs WHERE userId = ? AND storeId = ? AND (checkOutAt IS NULL OR checkOutAt = '') ORDER BY checkInAt DESC LIMIT 1"
  )
    .bind(userId, storeId)
    .first<JsonObj>();
  let durationMinutes = 0;
  let earnedAmount = 0;
  let resolvedOutIso = now;
  if (openRow) {
    const inMs = new Date(String(openRow.checkInAt)).getTime();
    // Chốt giờ tan ca tại thời điểm CUỐI CÙNG nhân viên còn ở quán / bắt đầu rời quán,
    // KHÔNG lấy giờ khuya lúc người dùng mới nhớ mở lại app!
    const candMs = effectiveOutIso ? new Date(effectiveOutIso).getTime() : NaN;
    const outMs =
      Number.isFinite(candMs) && candMs > inMs && candMs <= nowMs
        ? candMs
        : nowMs;
    resolvedOutIso = new Date(outMs).toISOString();
    durationMinutes = Math.max(1, Math.round((outMs - inMs) / 60000));
    const rate = Math.max(0, Number(openRow.hourlyRate || userRow.hourlyRate || 0));
    earnedAmount = Math.round((durationMinutes / 60) * rate);
    const closedAtStr = resolvedOutIso !== now ? ` • chốt theo mốc rời quán` : '';
    const mergedNote = [String(openRow.note || '').trim(), `${reasonNote}${closedAtStr}`].filter(Boolean).join(' • ');
    await env.DB.batch([
      env.DB.prepare(
        'UPDATE AttendanceLogs SET checkOutAt = ?, durationMinutes = ?, hourlyRate = ?, earnedAmount = ?, note = ?, updatedAt = ? WHERE id = ?'
      ).bind(resolvedOutIso, durationMinutes, rate, earnedAmount, mergedNote, now, String(openRow.id)),
      env.DB.prepare("UPDATE Users SET isOnShift = 0, outOfRangeSince = '', updatedAt = ? WHERE id = ?").bind(now, userId),
    ]);
  } else {
    await env.DB.prepare("UPDATE Users SET isOnShift = 0, outOfRangeSince = '', updatedAt = ? WHERE id = ?").bind(now, userId).run();
  }
  await logAudit(
    env,
    { id: userId, email, fullName } as HydratedUser,
    'SHIFT_AUTO_CHECKOUT',
    'user',
    userId,
    `${fullName} tự động kết thúc ca: ${reasonNote} (${durationMinutes} phút • ${formatVnd(earnedAmount)})`,
    '',
    storeId
  );
  const appBase = env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : '';
  await broadcastWebPush(
    env,
    'issue',
    {
      title: `⚠️ Cảnh báo quên tan ca • ${fullName}`,
      body: `${fullName} đã rời khỏi vị trí quán quá 15 phút. Hệ thống đã tự động kết thúc ca (${durationMinutes} phút).`,
      tag: `autocheckout-${userId}`,
      url: `${appBase}/?tab=payroll`,
    },
    undefined,
    storeId,
    true
  ).catch(() => null);
  return { durationMinutes, earnedAmount, checkOutAt: resolvedOutIso };
}

async function sendOrderPushNotification(env: Env, order: JsonObj, kind: 'new_order' | 'step', storeId = DEFAULT_STORE_ID): Promise<void> {
  const items = (order.items as JsonObj[]) || [];
  const totalQty = items.reduce((s, it) => s + Number(it.quantity || 1), 0);
  const preview = items
    .slice(0, 2)
    .map((it) => `${Number(it.quantity || 1)}× ${String(it.name || '')}`)
    .join(', ');
  const tableName = String(order.tableName || 'Mang đi');
  const title =
    kind === 'new_order'
      ? `🆕 Đơn mới • ${tableName}`
      : `🔔 Chuyển bước • ${tableName}`;
  const body = `${preview}${items.length > 2 ? ` (+${items.length - 2} món)` : ''} • ${totalQty} món • ${formatVnd(order.total)}`;
  const appBase = env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : '';
  const targetUrl = `${appBase}/?tab=orders&orderId=${encodeURIComponent(String(order.id || ''))}`;
  await broadcastWebPush(
    env,
    kind,
    { title, body, tag: `order-${String(order.id)}`, url: targetUrl },
    String(order.currentStepId || 'receive'),
    storeId
  );
}

/* ============================================================
 * CORE BUSINESS ACTIONS
 * ============================================================ */

async function handleCreateOrder(
  env: Env,
  ctx: ExecutionContext,
  payload: JsonObj,
  user: HydratedUser | null,
  isGuest: boolean,
  storeId = DEFAULT_STORE_ID
): Promise<JsonObj> {
  const items = (payload.items as JsonObj[]) || [];
  if (!items.length) return { ok: false, error: 'Đơn hàng chưa có món nào.' };

  const [wfs, menu] = await Promise.all([getAllWorkflowsHydrated(env, storeId), getAllMenuHydrated(env, storeId)]);
  const orderType = String(payload.orderType || 'dine_in');
  const wf = wfs.find((w) => w.active && w.orderType === orderType) || wfs.find((w) => w.active);
  const steps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
  const firstStepId = steps.length ? String(steps[0].id) : 'receive';

  const menuById = new Map(menu.map((m) => [String(m.id), m]));
  const menuByName = new Map(menu.map((m) => [String(m.name).trim().toLowerCase(), m]));

  let subtotal = 0;
  const orderId = makeId('ord');
  const now = nowIso();
  const itemRows: { id: string; menuItemId: string; name: string; unitPrice: number; quantity: number; selectedOptions: string[]; note: string }[] = [];

  for (const it of items) {
    const qty = Math.floor(Number(it.quantity));
    if (Number.isNaN(qty) || qty <= 0 || qty > 500) {
      return { ok: false, error: `Số lượng món "${String(it.name || '')}" không hợp lệ.` };
    }
    const opts = Array.isArray(it.selectedOptions) ? it.selectedOptions.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const dish = ((it.menuItemId && menuById.get(String(it.menuItemId))) || menuByName.get(String(it.name || '').trim().toLowerCase())) as JsonObj | undefined;
    let unitPrice = 0;
    let name = String(it.name || '').trim();
    if (dish) {
      name = String(dish.name);
      unitPrice = Math.max(0, Number(dish.price || 0));
      const extraMap = new Map<string, number>();
      for (const g of (dish.options as JsonObj[]) || []) {
        for (const c of (g.choices as JsonObj[]) || []) {
          extraMap.set(String(c.label).trim().toLowerCase(), Math.max(0, Number(c.extraPrice || 0)));
        }
      }
      for (const o of opts) unitPrice += extraMap.get(o.toLowerCase()) || 0;
    } else {
      if (isGuest) return { ok: false, error: `Món "${name}" không còn trong thực đơn.` };
      unitPrice = Number(it.unitPrice || 0);
      if (Number.isNaN(unitPrice) || unitPrice < 0) return { ok: false, error: 'Đơn giá không hợp lệ.' };
    }
    subtotal += unitPrice * qty;
    itemRows.push({ id: makeId('oi'), menuItemId: dish ? String(dish.id) : '', name, unitPrice, quantity: qty, selectedOptions: opts, note: String(it.note || '') });
  }

  const discount = isGuest ? 0 : Math.max(0, Number(payload.discount || 0));
  const total = Math.max(0, subtotal - discount);
  const mmdd = todayVnStr().slice(5).replace('-', '');
  const code = `ORD-${mmdd}-${Math.floor(1000 + Math.random() * 9000)}`;
  const tableId = String(payload.tableId || '');
  const tableName = String(payload.tableName || (orderType === 'takeaway' ? 'Mang đi' : 'Tại bàn'));
  const guestName = String(payload.guestName || (isGuest ? 'Khách QR' : user?.fullName || 'Khách'));
  const actorName = isGuest ? 'Khách QR' : user?.fullName || 'System';

  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      'INSERT INTO Orders (id, orderCode, tableId, tableName, orderType, guestName, note, subtotal, discount, total, status, paymentStatus, paymentMethod, currentStepId, workflowId, createdBy, storeId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(orderId, code, tableId, tableName, orderType, guestName, String(payload.note || ''), subtotal, discount, total, 'processing', 'unpaid', '', firstStepId, String(wf?.id || ''), isGuest ? 'guest_qr' : user?.email || 'system', storeId, now, now),
    env.DB.prepare(
      'INSERT INTO OrderStepHistory (id, orderId, stepId, nextStepId, action, actorName, actedAt, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(makeId('osh'), orderId, firstStepId, '', 'created', actorName, now, String(payload.note || '')),
  ];
  for (const r of itemRows) {
    stmts.push(
      env.DB.prepare('INSERT INTO OrderItems (id, orderId, menuItemId, name, unitPrice, quantity, selectedOptionsText, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(r.id, orderId, r.menuItemId, r.name, r.unitPrice, r.quantity, r.selectedOptions.join(' | '), r.note)
    );
  }
  if (tableId) {
    stmts.push(env.DB.prepare("UPDATE Tables SET status = 'occupied', activeOrderId = ?, updatedAt = ? WHERE id = ?").bind(orderId, now, tableId));
  }
  await env.DB.batch(stmts);
  await bumpOrdersVersion(env, 'new_order', `Đơn mới ${code} (${tableName})`, storeId);
  await logAudit(env, { email: isGuest ? 'guest_qr' : user?.email, fullName: actorName }, 'ORDER_CREATE', 'order', orderId, `Tạo đơn ${code} (${tableName})`, `total=${total}`, storeId);

  const hydrated: JsonObj = {
    id: orderId,
    orderCode: code,
    tableId,
    tableName,
    orderType,
    guestName,
    note: String(payload.note || ''),
    subtotal,
    discount,
    total,
    status: 'processing',
    paymentStatus: 'unpaid',
    paymentMethod: '',
    currentStepId: firstStepId,
    workflowId: String(wf?.id || ''),
    createdBy: isGuest ? 'guest_qr' : user?.email || 'system',
    createdAt: now,
    updatedAt: now,
    items: itemRows.map((r) => ({ menuItemId: r.menuItemId, name: r.name, unitPrice: r.unitPrice, quantity: r.quantity, selectedOptions: r.selectedOptions, note: r.note })),
    stepHistory: [{ stepId: firstStepId, nextStepId: '', action: 'created', by: actorName, at: now, note: String(payload.note || '') }],
    checklist: {},
    issues: [],
  };
  ctx.waitUntil(sendOrderPushNotification(env, hydrated, 'new_order', storeId).catch(() => null));
  return { ok: true, order: hydrated };
}

async function handleAdvanceOrder(env: Env, ctx: ExecutionContext, payload: JsonObj, user: HydratedUser): Promise<JsonObj> {
  const order = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(String(payload.orderId || '')).first<JsonObj>();
  if (!order) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
  const orderStoreId = String(order.storeId || DEFAULT_STORE_ID);
  if (!user.isSuperAdmin && orderStoreId !== user.storeId) return { ok: false, error: 'Không có quyền truy cập đơn của quán khác.' };
  if (String(order.status) !== 'processing') return { ok: false, error: 'Đơn đã được xử lý trước đó.' };
  if (!user.permissions.manageGeneral && !user.permissions.steps.includes(String(order.currentStepId))) {
    return { ok: false, error: 'Bạn không có quyền thực hiện bước này.' };
  }

  const wfs = await getAllWorkflowsHydrated(env, orderStoreId);
  const wf = wfs.find((w) => w.id === order.workflowId) || wfs.find((w) => w.active);
  const steps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
  const idx = steps.findIndex((s) => s.id === order.currentStepId);
  const isLast = idx === -1 || idx >= steps.length - 1;
  const nextStepId = isLast ? 'completed' : String(steps[idx + 1].id);
  const newStatus = isLast ? 'completed' : 'processing';
  const now = nowIso();

  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('INSERT INTO OrderStepHistory (id, orderId, stepId, nextStepId, action, actorName, actedAt, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(makeId('osh'), String(order.id), String(order.currentStepId), nextStepId, isLast ? 'completed' : 'advanced', user.fullName, now, String(payload.note || '')),
    env.DB.prepare('UPDATE Orders SET currentStepId = ?, status = ?, updatedAt = ? WHERE id = ?').bind(nextStepId, newStatus, now, String(order.id)),
  ];
  if (order.tableId && nextStepId === 'payment') {
    stmts.push(env.DB.prepare("UPDATE Tables SET status = 'waiting_payment', updatedAt = ? WHERE id = ?").bind(now, String(order.tableId)));
  }
  await env.DB.batch(stmts);
  await bumpOrdersVersion(env, 'update', `${isLast ? 'Hoàn tất ' : 'Cập nhật '}${String(order.orderCode)}`, orderStoreId);
  await logAudit(env, user, 'ORDER_STEP_ADVANCE', 'order', String(order.id), `${order.orderCode} → ${nextStepId}`, '', orderStoreId);

  const hydrated = await getOrderHydratedById(env, String(order.id));
  if (hydrated && !isLast) {
    ctx.waitUntil(sendOrderPushNotification(env, hydrated, 'step', orderStoreId).catch(() => null));
  }
  return { ok: true, order: hydrated };
}

async function handleCancelOrder(env: Env, ctx: ExecutionContext, payload: JsonObj, user: HydratedUser): Promise<JsonObj> {
  const reason = String(payload.reason || '').trim();
  if (!reason) return { ok: false, error: 'Bắt buộc nhập lý do hủy đơn.' };
  const order = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(String(payload.orderId || '')).first<JsonObj>();
  if (!order) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
  const orderStoreId = String(order.storeId || DEFAULT_STORE_ID);
  if (!user.isSuperAdmin && orderStoreId !== user.storeId) return { ok: false, error: 'Không có quyền hủy đơn của quán khác.' };
  const p = user.permissions;
  if (!p.manageGeneral && !p.steps.some((s) => ['receive', 'kitchen', 'payment'].includes(s))) {
    return { ok: false, error: 'Bạn không có quyền hủy đơn.' };
  }
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO OrderStepHistory (id, orderId, stepId, nextStepId, action, actorName, actedAt, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(makeId('osh'), String(order.id), String(order.currentStepId), 'cancelled', 'cancelled', user.fullName, now, `Hủy đơn: ${reason}`),
    env.DB.prepare('INSERT INTO OrderIssues (id, orderId, stepId, type, message, reportedBy, reportedAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(makeId('iss'), String(order.id), String(order.currentStepId), 'other', `Hủy đơn: ${reason}`, user.fullName, now),
    env.DB.prepare("UPDATE Orders SET status = 'cancelled', currentStepId = 'cancelled', updatedAt = ? WHERE id = ?").bind(now, String(order.id)),
  ]);

  if (order.tableId) {
    const other = await env.DB.prepare(
      "SELECT id FROM Orders WHERE tableId = ? AND id != ? AND (status = 'processing' OR (status != 'cancelled' AND paymentStatus != 'paid')) LIMIT 1"
    )
      .bind(String(order.tableId), String(order.id))
      .first<{ id: string }>();
    if (!other) {
      await env.DB.prepare("UPDATE Tables SET status = 'available', activeOrderId = '', updatedAt = ? WHERE id = ?").bind(now, String(order.tableId)).run();
    } else {
      await env.DB.prepare('UPDATE Tables SET activeOrderId = ?, updatedAt = ? WHERE id = ?').bind(other.id, now, String(order.tableId)).run();
    }
  }

  await bumpOrdersVersion(env, 'issue', `Hủy đơn ${String(order.orderCode)} (${reason})`, orderStoreId);
  await logAudit(env, user, 'ORDER_CANCEL', 'order', String(order.id), `Hủy đơn ${order.orderCode}: ${reason}`, '', orderStoreId);
  const hydrated = await getOrderHydratedById(env, String(order.id));
  if (hydrated) {
    ctx.waitUntil(
      broadcastWebPush(env, 'issue', {
        title: `❌ Đã hủy đơn ${String(order.orderCode)}`,
        body: `${String(order.tableName || 'Mang đi')} • ${user.fullName}: ${reason}`,
        tag: `order-${String(order.id)}`,
        url: `${env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : ''}/?tab=orders&orderId=${encodeURIComponent(String(order.id))}`,
      }, undefined, orderStoreId).catch(() => null)
    );
  }
  return { ok: true, order: hydrated };
}

/* ============================================================
 * API ROUTER
 * ============================================================ */

async function handleApi(env: Env, ctx: ExecutionContext, action: string, payload: JsonObj, token: string, workerOrigin = ''): Promise<JsonObj> {
  await ensureMultiTenantSchema(env);
  await ensureDefaultAdmin(env);

  // Public actions
  switch (action) {
    case 'ping':
      return { ok: true, serverTime: nowIso(), schema: 'cloudflare-d1-multi-tenant' };

    case 'getPublicData': {
      const sr = await resolvePublicStore(env, payload);
      if (!sr.ok) return sr;
      const sid = sr.storeId;
      const [menu, tablesRes, annRes, settings] = await Promise.all([
        getAllMenuHydrated(env, sid),
        env.DB.prepare('SELECT * FROM Tables WHERE storeId = ? ORDER BY code ASC').bind(sid).all<JsonObj>(),
        env.DB.prepare('SELECT * FROM Announcements WHERE storeId = ? ORDER BY pinned DESC, createdAt DESC').bind(sid).all<JsonObj>(),
        getStoreConfig(env, sid),
      ]);
      return {
        ok: true,
        store: { id: sid, slug: String(sr.store.slug), name: String(sr.store.name), status: String(sr.store.status) },
        menu,
        tables: tablesRes.results,
        announcements: annRes.results.map((a) => ({ ...a, pinned: toBool(a.pinned) })),
        settings,
      };
    }

    case 'getTableOrders': {
      const sr = await resolvePublicStore(env, payload);
      if (!sr.ok) return sr;
      const sid = sr.storeId;
      const code = String(payload.tableCode || '').trim().toLowerCase();
      const workflows = await getAllWorkflowsHydrated(env, sid);
      if (!code) return { ok: true, tableOrders: [], workflows };
      const tbl = await env.DB.prepare('SELECT * FROM Tables WHERE storeId = ? AND (lower(code) = ? OR lower(id) = ? OR lower(name) = ?) LIMIT 1')
        .bind(sid, code, code, code)
        .first<JsonObj>();
      if (tbl && String(tbl.status) === 'available') return { ok: true, tableOrders: [], workflows };
      const active = await getActiveOrdersHydrated(env, sid);
      const tableOrders = active.filter((o) => {
        if (o.status === 'cancelled' || (o.status === 'completed' && o.paymentStatus === 'paid')) return false;
        const oid = String(o.tableId || '').toLowerCase();
        const oname = String(o.tableName || '').toLowerCase();
        if (oid === code || oname === code || oname === `bàn ${code}`) return true;
        if (tbl) return oid === String(tbl.id).toLowerCase() || oname === String(tbl.name).toLowerCase() || oid === String(tbl.code).toLowerCase();
        return false;
      });
      return { ok: true, tableOrders, workflows };
    }

    case 'createGuestOrder': {
      const sr = await resolvePublicStore(env, payload);
      if (!sr.ok) return sr;
      return handleCreateOrder(env, ctx, payload, null, true, sr.storeId);
    }

    case 'guestCallStaff': {
      const sr = await resolvePublicStore(env, payload);
      if (!sr.ok) return sr;
      const sid = sr.storeId;
      const type = String(payload.type || 'support') === 'bill' ? 'bill' : 'support';
      const tableId = String(payload.tableId || '').trim();
      const tableName = String(payload.tableName || 'Khách QR').trim();
      const key = `call_${sid}_${(tableId || tableName).replace(/[^a-zA-Z0-9_-]/g, '_')}_${type}`;
      const nowMs = Date.now();
      const rl = await env.DB.prepare('SELECT expiresAt FROM RateLimits WHERE key = ?').bind(key).first<{ expiresAt: number }>();
      if (rl && rl.expiresAt > nowMs) {
        const left = Math.max(1, Math.ceil((rl.expiresAt - nowMs) / 1000));
        return { ok: false, cooldownLeft: left, error: `Vui lòng đợi ${left} giây nữa để gửi lại yêu cầu.` };
      }
      await env.DB.prepare('INSERT INTO RateLimits (key, expiresAt) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET expiresAt = excluded.expiresAt')
        .bind(key, nowMs + 60000)
        .run();
      if (type === 'bill' && tableId) {
        await env.DB.prepare("UPDATE Tables SET status = 'waiting_payment', updatedAt = ? WHERE id = ? AND storeId = ? AND status != 'available'").bind(nowIso(), tableId, sid).run();
      }
      const msgText = type === 'bill' ? 'Yêu cầu tính tiền' : 'Cần nhân viên hỗ trợ tại bàn';
      await bumpOrdersVersion(env, 'issue', `${type === 'bill' ? '💰 ' : '🔔 '}${tableName}: ${msgText}`, sid);
      ctx.waitUntil(
        broadcastWebPush(env, 'issue', {
          title: `${type === 'bill' ? '💰 Yêu cầu tính tiền' : '🔔 Gọi nhân viên'} • ${tableName}`,
          body: msgText,
          tag: `call-${sid}-${tableId || tableName}-${type}`,
          url: `${env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : ''}/?tab=tables&tableId=${encodeURIComponent(tableId)}`,
        }, undefined, sid).catch(() => null)
      );
      return { ok: true, cooldownLeft: 60 };
    }

    case 'cancelGuestOrderItem': {
      const orderId = String(payload.orderId || '');
      const itemIndex = Number(payload.itemIndex);
      const ord = await getOrderHydratedById(env, orderId);
      if (!ord || ord.status !== 'processing') return { ok: false, error: 'Đơn hàng không thể hủy món nữa.' };
      const wfs = await getAllWorkflowsHydrated(env);
      const wf = wfs.find((w) => w.id === ord.workflowId) || wfs.find((w) => w.active);
      const steps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
      const approvalStep = steps.length ? String(steps[0].id) : 'receive';
      if (ord.currentStepId !== approvalStep) {
        return { ok: false, error: 'Món này đã được duyệt, không thể tự hủy. Vui lòng gọi nhân viên hỗ trợ.' };
      }
      const items = (ord.items as JsonObj[]) || [];
      if (Number.isNaN(itemIndex) || itemIndex < 0 || itemIndex >= items.length) return { ok: false, error: 'Không tìm thấy món.' };
      const removed = items[itemIndex];
      const remaining = items.filter((_, i) => i !== itemIndex);
      const now = nowIso();
      if (remaining.length === 0) {
        await env.DB.prepare("UPDATE Orders SET status = 'cancelled', currentStepId = 'cancelled', subtotal = 0, total = 0, updatedAt = ? WHERE id = ?").bind(now, orderId).run();
        if (ord.tableId) {
          const other = await env.DB.prepare("SELECT id FROM Orders WHERE tableId = ? AND id != ? AND status = 'processing' LIMIT 1").bind(String(ord.tableId), orderId).first();
          if (!other) await env.DB.prepare("UPDATE Tables SET status = 'available', activeOrderId = '', updatedAt = ? WHERE id = ?").bind(now, String(ord.tableId)).run();
        }
        const ordStoreId = String(ord.storeId || DEFAULT_STORE_ID);
        await bumpOrdersVersion(env, 'update', `Khách đã hủy đơn ${String(ord.orderCode)}`, ordStoreId);
        ctx.waitUntil(
          broadcastWebPush(env, 'issue', {
            title: `🚫 Khách hủy đơn ${String(ord.orderCode)}`,
            body: `${String(ord.tableName || 'Mang đi')} • Hủy món cuối: ${String(removed.name)}`,
            tag: `order-${orderId}`,
          }, undefined, ordStoreId).catch(() => null)
        );
        return { ok: true, cancelled: true, orderId };
      }
      const stmts: D1PreparedStatement[] = [env.DB.prepare('DELETE FROM OrderItems WHERE orderId = ?').bind(orderId)];
      let subtotal = 0;
      for (const it of remaining) {
        subtotal += Number(it.unitPrice || 0) * Number(it.quantity || 1);
        stmts.push(
          env.DB.prepare('INSERT INTO OrderItems (id, orderId, menuItemId, name, unitPrice, quantity, selectedOptionsText, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(makeId('oi'), orderId, String(it.menuItemId || ''), String(it.name), Number(it.unitPrice || 0), Number(it.quantity || 1), ((it.selectedOptions as string[]) || []).join(' | '), String(it.note || ''))
        );
      }
      const total = Math.max(0, subtotal - Number(ord.discount || 0));
      stmts.push(env.DB.prepare('UPDATE Orders SET subtotal = ?, total = ?, updatedAt = ? WHERE id = ?').bind(subtotal, total, now, orderId));
      await env.DB.batch(stmts);
      await bumpOrdersVersion(env, 'update', `Khách hủy món "${String(removed.name)}"`);
      return { ok: true, cancelled: false, orderId, subtotal, total, items: remaining, updatedAt: now };
    }

    case 'authLogin': {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const u = await env.DB.prepare('SELECT * FROM Users WHERE lower(email) = ?').bind(email).first<JsonObj>();
      if (!u || String(u.passwordHash) !== (await hashPassword(env, password))) {
        return { ok: false, error: 'Tài khoản hoặc mật khẩu không chính xác.' };
      }
      if (u.status !== 'active') return { ok: false, error: u.status === 'locked' ? 'Tài khoản đã bị khóa.' : 'Tài khoản đang chờ duyệt.' };
      const uStoreId = String(u.storeId || DEFAULT_STORE_ID);
      const isSuper = toBool(u.isSuperAdmin) || String(u.email).toLowerCase() === 'admin';
      if (!isSuper) {
        const st = await env.DB.prepare('SELECT name, status, expiresAt FROM Stores WHERE id = ?').bind(uStoreId).first<{ name: string; status: string; expiresAt: string }>();
        if (!st || st.status !== 'active') return { ok: false, error: 'Quán của bạn đang tạm khóa. Vui lòng liên hệ quản trị viên.' };
        if (st.expiresAt && new Date(st.expiresAt).getTime() < Date.now()) {
          return { ok: false, error: `Gói sử dụng của "${st.name}" đã hết hạn. Vui lòng gia hạn.` };
        }
      }
      const sessTok = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await env.DB.prepare('INSERT INTO Sessions (token, userId, email, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?)')
        .bind(sessTok, String(u.id), String(u.email), 'never', nowIso())
        .run();
      const user = await hydrateUser(env, u);
      await logAudit(env, user, 'USER_LOGIN', 'user', user.id, 'Đăng nhập hệ thống');
      return { ok: true, token: sessTok, user };
    }

    case 'authLogout':
      if (token) await env.DB.prepare('DELETE FROM Sessions WHERE token = ?').bind(token).run();
      return { ok: true };

    case 'authMe': {
      const me = await getSessionUser(env, token);
      if (!me) return { ok: false, error: 'Chưa đăng nhập hoặc phiên đã hết hạn.', code: 'UNAUTHORIZED' };
      return { ok: true, user: me };
    }
  }

  // Protected actions
  const user = await getSessionUser(env, token);
  if (!user) return { ok: false, error: 'Vui lòng đăng nhập để tiếp tục.', code: 'UNAUTHORIZED' };
  if (user.status !== 'active') return { ok: false, error: 'Tài khoản đang bị khóa hoặc chờ duyệt.', code: 'FORBIDDEN' };

  // Super Admin có thể chọn quán đang quản lý qua payload.__storeId; chủ quán & nhân viên luôn khóa chặt vào user.storeId
  const sid = user.isSuperAdmin && payload.__storeId ? String(payload.__storeId) : user.storeId;

  const requireGeneral = () => (user.permissions.manageGeneral || user.isSuperAdmin ? null : { ok: false, error: 'Cần quyền Quản lý chung.' });
  const requireAdmin = () => (user.permissions.adminAccounts || user.isSuperAdmin ? null : { ok: false, error: 'Cần quyền Chủ quán / Admin Tài khoản.' });
  const requireSuper = () => (user.isSuperAdmin ? null : { ok: false, error: 'Chỉ Super Admin hệ thống mới có quyền quản lý các quán.' });

  switch (action) {
    case 'checkOrdersVersion':
      return {
        ok: true,
        version: (await getSetting(env, storeKey(sid, 'ordersVersion'))) || '1',
        eventType: (await getSetting(env, storeKey(sid, 'ordersLastType'))) || 'init',
        message: (await getSetting(env, storeKey(sid, 'ordersLastMsg'))) || '',
      };

    case 'loadInitialData':
      return {
        ok: true,
        appUrl: env.PUBLIC_APP_URL || '',
        user,
        settings: await getStoreConfig(env, sid),
        workflows: await getAllWorkflowsHydrated(env, sid),
        orders: await getAllOrdersHydrated(env, sid),
        announcements: (await env.DB.prepare('SELECT * FROM Announcements WHERE storeId = ? ORDER BY pinned DESC, createdAt DESC').bind(sid).all<JsonObj>()).results.map((a) => ({ ...a, pinned: toBool(a.pinned) })),
        syncedAt: nowIso(),
      };

    case 'loadTabData': {
      const tab = String(payload.tab || 'dashboard');
      const res: JsonObj = { ok: true, tab, appUrl: env.PUBLIC_APP_URL || '', syncedAt: nowIso() };
      if (tab === 'dashboard') {
        res.orders = await getAllOrdersHydrated(env, sid);
        res.workflows = await getAllWorkflowsHydrated(env, sid);
        res.announcements = (await env.DB.prepare('SELECT * FROM Announcements WHERE storeId = ? ORDER BY pinned DESC, createdAt DESC').bind(sid).all<JsonObj>()).results.map((a) => ({ ...a, pinned: toBool(a.pinned) }));
      } else if (tab === 'orders') {
        res.orders = await getActiveOrdersHydrated(env, sid);
        res.workflows = await getAllWorkflowsHydrated(env, sid);
        res.menu = await getAllMenuHydrated(env, sid);
        res.settings = await getStoreConfig(env, sid);
      } else if (tab === 'menu') {
        res.categories = (await env.DB.prepare('SELECT * FROM MenuCategories WHERE storeId = ? ORDER BY sortOrder ASC').bind(sid).all<JsonObj>()).results;
        res.menu = await getAllMenuHydrated(env, sid);
      } else if (tab === 'tables') {
        res.tables = (await env.DB.prepare('SELECT * FROM Tables WHERE storeId = ? ORDER BY code ASC').bind(sid).all<JsonObj>()).results;
        res.orders = await getActiveOrdersHydrated(env, sid);
        res.menu = await getAllMenuHydrated(env, sid);
        res.workflows = await getAllWorkflowsHydrated(env, sid);
        res.settings = await getStoreConfig(env, sid);
      } else if (tab === 'workflows') {
        res.workflows = await getAllWorkflowsHydrated(env, sid);
      } else if (tab === 'documents') {
        res.documents = (await env.DB.prepare('SELECT * FROM Documents WHERE storeId = ? ORDER BY createdAt DESC').bind(sid).all<JsonObj>()).results;
      } else if (tab === 'audit') {
        const { results } = await env.DB.prepare('SELECT * FROM AuditLogs WHERE storeId = ? ORDER BY timestamp DESC LIMIT 10').bind(sid).all<JsonObj>();
        const cntRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM AuditLogs WHERE storeId = ?').bind(sid).first<{ c: number }>();
        res.auditLogs = results;
        res.auditTotal = Number(cntRow?.c || results.length);
      } else if (tab === 'accounts') {
        if (requireAdmin()) return requireAdmin()!;
        res.users = await getAllUsersHydrated(env, sid);
        res.workflows = await getAllWorkflowsHydrated(env, sid);
        res.settings = await getStoreConfig(env, sid);
      } else if (tab === 'notifications') {
        await ensurePushTable(env);
        const { results } = await env.DB.prepare('SELECT endpoint, userId, deviceLabel, notifyNewOrder, notifyStep, notifyIssue, notifyReport, createdAt, updatedAt FROM PushSubscriptions WHERE storeId = ? ORDER BY updatedAt DESC').bind(sid).all<JsonObj>();
        res.vapidPublicKey = env.VAPID_PUBLIC_KEY || '';
        res.pushSubscriptions = results.map((s) => ({
          endpoint: String(s.endpoint),
          userId: String(s.userId || ''),
          deviceLabel: String(s.deviceLabel || 'Thiết bị'),
          notifyNewOrder: toBool(s.notifyNewOrder),
          notifyStep: toBool(s.notifyStep),
          notifyIssue: toBool(s.notifyIssue),
          notifyReport: toBool(s.notifyReport),
          createdAt: String(s.createdAt || ''),
          updatedAt: String(s.updatedAt || ''),
        }));
        res.settings = await getStoreConfig(env, sid);
      } else if (tab === 'backup') {
        if (requireGeneral()) return requireGeneral()!;
        res.orders = await getAllOrdersHydrated(env, sid);
        res.settings = await getStoreConfig(env, sid);
      } else if (tab === 'stores') {
        if (requireSuper()) return requireSuper()!;
        const { results: stores } = await env.DB.prepare('SELECT * FROM Stores ORDER BY createdAt ASC').all<JsonObj>();
        res.stores = stores;
      }
      return res;
    }

    case 'createOrder':
      return handleCreateOrder(env, ctx, payload, user, false, sid);
    case 'advanceOrderStep':
      return handleAdvanceOrder(env, ctx, payload, user);
    case 'cancelOrder':
      return handleCancelOrder(env, ctx, payload, user);

    case 'approveAllPendingOrders': {
      const tableId = String(payload.tableId || '');
      const wfs = await getAllWorkflowsHydrated(env, sid);
      const primary = wfs.find((w) => w.isDefault && w.active) || wfs.find((w) => w.active);
      const enabled = ((primary?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
      const targetStep = enabled.length ? String(enabled[0].id) : 'receive';
      if (!user.permissions.manageGeneral && !user.permissions.steps.includes(targetStep)) {
        return { ok: false, error: 'Bạn không có quyền duyệt hàng loạt.' };
      }
      const query = tableId
        ? env.DB.prepare("SELECT id FROM Orders WHERE storeId = ? AND status = 'processing' AND currentStepId = ? AND tableId = ?").bind(sid, targetStep, tableId)
        : env.DB.prepare("SELECT id FROM Orders WHERE storeId = ? AND status = 'processing' AND currentStepId = ?").bind(sid, targetStep);
      const { results } = await query.all<{ id: string }>();
      let count = 0;
      for (const r of results) {
        const res = await handleAdvanceOrder(env, ctx, { orderId: r.id, note: 'Duyệt hàng loạt' }, user);
        if (res.ok) count++;
      }
      return { ok: true, approvedCount: count };
    }

    case 'updateOrderItems': {
      const orderId = String(payload.orderId || '');
      const ord = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(orderId).first<JsonObj>();
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      const items = (payload.items as JsonObj[]) || [];
      const stmts: D1PreparedStatement[] = [env.DB.prepare('DELETE FROM OrderItems WHERE orderId = ?').bind(orderId)];
      let subtotal = 0;
      for (const it of items) {
        const up = Math.max(0, Number(it.unitPrice || it.price || 0));
        const qty = Math.max(1, Math.floor(Number(it.quantity || 1)));
        subtotal += up * qty;
        stmts.push(
          env.DB.prepare('INSERT INTO OrderItems (id, orderId, menuItemId, name, unitPrice, quantity, selectedOptionsText, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(makeId('oi'), orderId, String(it.menuItemId || ''), String(it.name || ''), up, qty, ((it.selectedOptions as string[]) || []).join(' | '), String(it.note || ''))
        );
      }
      const discount = payload.discount !== undefined ? Math.max(0, Number(payload.discount || 0)) : Number(ord.discount || 0);
      const total = Math.max(0, subtotal - discount);
      stmts.push(env.DB.prepare('UPDATE Orders SET subtotal = ?, discount = ?, total = ?, updatedAt = ? WHERE id = ?').bind(subtotal, discount, total, nowIso(), orderId));
      await env.DB.batch(stmts);
      await bumpOrdersVersion(env, 'update', `Sửa món đơn ${String(ord.orderCode)}`, String(ord.storeId || sid));
      await logAudit(env, user, 'ORDER_ITEMS_UPDATE', 'order', orderId, `Cập nhật món đơn ${String(ord.orderCode)} (tổng ${formatVnd(total)})`, '', String(ord.storeId || sid));
      const hydrated = await getOrderHydratedById(env, orderId);
      return { ok: true, order: hydrated };
    }

    case 'updateOrderPayment': {
      const orderId = String(payload.orderId || '');
      const nextPayStatus = String(payload.paymentStatus || 'paid');
      if (nextPayStatus === 'paid') {
        const ord = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(orderId).first<JsonObj>();
        if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
        if (String(ord.status) === 'cancelled') return { ok: false, error: 'Đơn hàng đã hủy, không thể thanh toán.' };
        const ordStoreId = String(ord.storeId || sid);
        const wfs = await getAllWorkflowsHydrated(env, ordStoreId);
        const wf = wfs.find((w) => w.active && w.orderType === String(ord.orderType || 'dine_in')) || wfs.find((w) => w.active);
        const wfSteps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
        const approvalStepId = wfSteps.length ? String(wfSteps[0].id) : 'receive';
        if (String(ord.status) === 'processing' && String(ord.currentStepId) === approvalStepId) {
          return { ok: false, error: 'Đơn còn món chưa duyệt! Vui lòng duyệt đơn trước khi thanh toán.' };
        }
      }
      await env.DB.prepare('UPDATE Orders SET paymentStatus = ?, paymentMethod = ?, updatedAt = ? WHERE id = ?')
        .bind(nextPayStatus, String(payload.paymentMethod || 'cash'), nowIso(), orderId)
        .run();
      await bumpOrdersVersion(env, 'update', 'Cập nhật thanh toán', sid);
      await logAudit(env, user, 'ORDER_PAYMENT_UPDATE', 'order', orderId, `Cập nhật thanh toán đơn ${orderId}: ${nextPayStatus} (${String(payload.paymentMethod || 'cash')})`, '', sid);
      return { ok: true, order: await getOrderHydratedById(env, orderId) };
    }

    case 'settleTable': {
      const tableId = String(payload.tableId || '');
      const method = String(payload.paymentMethod || 'cash');
      const now = nowIso();
      const activeRows = await env.DB.prepare(
        "SELECT id, orderCode, orderType, status, currentStepId, storeId FROM Orders WHERE tableId = ? AND status != 'cancelled' AND (status != 'completed' OR paymentStatus != 'paid')"
      ).bind(tableId).all<JsonObj>();
      const openOrders = activeRows.results || [];
      if (openOrders.length > 0) {
        const tblStoreId = String(openOrders[0].storeId || sid);
        const wfs = await getAllWorkflowsHydrated(env, tblStoreId);
        const unapproved = openOrders.filter((o) => {
          const wf = wfs.find((w) => w.active && w.orderType === String(o.orderType || 'dine_in')) || wfs.find((w) => w.active);
          const wfSteps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
          const approvalStepId = wfSteps.length ? String(wfSteps[0].id) : 'receive';
          return String(o.status) === 'processing' && String(o.currentStepId) === approvalStepId;
        });
        if (unapproved.length > 0) {
          return {
            ok: false,
            error: `Bàn còn ${unapproved.length} đơn chưa duyệt (${unapproved.map((o) => String(o.orderCode)).join(', ')}). Vui lòng duyệt hoặc hủy món chưa duyệt trước khi thanh toán!`,
          };
        }
      }
      await env.DB.batch([
        env.DB.prepare("UPDATE Orders SET status = 'completed', currentStepId = 'completed', paymentStatus = 'paid', paymentMethod = ?, updatedAt = ? WHERE tableId = ? AND status != 'cancelled' AND (status != 'completed' OR paymentStatus != 'paid')").bind(method, now, tableId),
        env.DB.prepare("UPDATE Tables SET status = 'available', activeOrderId = '', updatedAt = ? WHERE id = ?").bind(now, tableId),
      ]);
      await bumpOrdersVersion(env, 'update', 'Thanh toán & đóng bàn thành công');
      await logAudit(env, user, 'TABLE_SETTLE', 'table', tableId, `Thanh toán & đóng bàn (${method})`, '', sid);
      return { ok: true };
    }

    case 'loadAuditLogs': {
      const limit = Math.min(50, Math.max(1, Number(payload.limit || 10)));
      const offset = Math.max(0, Number(payload.offset || 0));
      const { results } = await env.DB.prepare(
        'SELECT * FROM AuditLogs WHERE storeId = ? ORDER BY timestamp DESC LIMIT ? OFFSET ?'
      ).bind(sid, limit, offset).all<JsonObj>();
      const cntRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM AuditLogs WHERE storeId = ?').bind(sid).first<{ c: number }>();
      const total = Number(cntRow?.c || 0);
      return {
        ok: true,
        auditLogs: results,
        total,
        hasMore: offset + results.length < total,
      };
    }

    case 'saveTable': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const isEdit = Boolean(payload.id);
      const id = String(payload.id || makeId('tbl'));
      const rawCode = String(payload.code || `B${Math.floor(10 + Math.random() * 89)}`).trim().toUpperCase();
      const code = sid === DEFAULT_STORE_ID || rawCode.includes('-') ? rawCode : `${sid.slice(-4).toUpperCase()}-${rawCode}`;
      await env.DB.prepare(
        'INSERT INTO Tables (id, code, name, area, capacity, status, activeOrderId, storeId, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, name = excluded.name, area = excluded.area, capacity = excluded.capacity, status = excluded.status, updatedAt = excluded.updatedAt'
      )
        .bind(id, code, String(payload.name || rawCode), String(payload.area || 'Tầng 1'), Number(payload.capacity || 4), String(payload.status || 'available'), String(payload.activeOrderId || ''), sid, now)
        .run();
      await logAudit(env, user, isEdit ? 'TABLE_UPDATE' : 'TABLE_CREATE', 'table', id, `${isEdit ? 'Cập nhật' : 'Tạo'} bàn ${String(payload.name || rawCode)} (${code})`, '', sid);
      return { ok: true, table: { id, code, name: payload.name || rawCode, area: payload.area || 'Tầng 1', capacity: Number(payload.capacity || 4), status: payload.status || 'available', updatedAt: now } };
    }
    case 'deleteTable': {
      if (requireGeneral()) return requireGeneral()!;
      const tid = String(payload.id || '');
      await env.DB.prepare('DELETE FROM Tables WHERE id = ? AND storeId = ?').bind(tid, sid).run();
      await logAudit(env, user, 'TABLE_DELETE', 'table', tid, `Xóa bàn ${tid}`, '', sid);
      return { ok: true };
    }

    case 'saveMenuCategory': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('cat'));
      const newName = String(payload.name || '').trim();
      if (!newName) return { ok: false, error: 'Tên loại sản phẩm không được để trống.' };
      const existingCat = await env.DB.prepare('SELECT name FROM MenuCategories WHERE id = ? AND storeId = ?').bind(id, sid).first<{ name: string }>();
      await env.DB.prepare(
        'INSERT INTO MenuCategories (id, name, sortOrder, description, storeId, updatedAt) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, sortOrder = excluded.sortOrder, description = excluded.description, updatedAt = excluded.updatedAt'
      )
        .bind(id, newName, Number(payload.sortOrder || 1), String(payload.description || ''), sid, now)
        .run();
      if (existingCat && existingCat.name && existingCat.name !== newName) {
        await env.DB.prepare('UPDATE MenuItems SET category = ?, updatedAt = ? WHERE category = ? AND storeId = ?')
          .bind(newName, now, existingCat.name, sid)
          .run();
      }
      await logAudit(env, user, payload.id ? 'CATEGORY_UPDATE' : 'CATEGORY_CREATE', 'category', id, `${payload.id ? 'Cập nhật' : 'Tạo'} loại thực đơn "${newName}"`, '', sid);
      return { ok: true, categories: (await env.DB.prepare('SELECT * FROM MenuCategories WHERE storeId = ? ORDER BY sortOrder ASC').bind(sid).all<JsonObj>()).results };
    }
    case 'deleteMenuCategory': {
      if (requireGeneral()) return requireGeneral()!;
      const id = String(payload.id || '');
      const existingCat = await env.DB.prepare('SELECT name FROM MenuCategories WHERE id = ? AND storeId = ?').bind(id, sid).first<{ name: string }>();
      if (existingCat?.name) {
        const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM MenuItems WHERE category = ? AND storeId = ?').bind(existingCat.name, sid).first<{ c: number }>();
        if (cnt && Number(cnt.c) > 0) {
          return { ok: false, error: `Còn ${cnt.c} món thuộc loại "${existingCat.name}". Vui lòng chuyển hoặc xóa món trước.` };
        }
      }
      await env.DB.prepare('DELETE FROM MenuCategories WHERE id = ? AND storeId = ?').bind(id, sid).run();
      await logAudit(env, user, 'CATEGORY_DELETE', 'category', id, `Xóa loại thực đơn "${existingCat?.name || id}"`, '', sid);
      return { ok: true, categories: (await env.DB.prepare('SELECT * FROM MenuCategories WHERE storeId = ? ORDER BY sortOrder ASC').bind(sid).all<JsonObj>()).results };
    }

    case 'saveMenuItem': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('m'));
      const name = String(payload.name || '').trim();
      const category = String(payload.category || '').trim();
      const price = Number(payload.price || 0);
      const imgs = Array.isArray(payload.images) ? payload.images.map((u) => String(u || '').trim()).filter(Boolean) : payload.imageUrl ? [String(payload.imageUrl).trim()] : [];
      if (!name) return { ok: false, error: 'Vui lòng nhập tên món ăn.' };
      if (!category) return { ok: false, error: 'Vui lòng chọn loại thực đơn cho món ăn.' };
      if (Number.isNaN(price) || price <= 0) return { ok: false, error: 'Giá bán món ăn phải lớn hơn 0 ₫.' };
      if (imgs.length === 0) return { ok: false, error: 'Bắt buộc có ít nhất 1 hình ảnh cho món ăn.' };
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          'INSERT INTO MenuItems (id, name, category, price, description, imageUrl, available, featured, storeId, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category, price = excluded.price, description = excluded.description, imageUrl = excluded.imageUrl, available = excluded.available, featured = excluded.featured, updatedAt = excluded.updatedAt'
        ).bind(id, name, category, price, String(payload.description || ''), imgs[0], payload.available !== false ? 1 : 0, payload.featured ? 1 : 0, sid, now),
        env.DB.prepare('DELETE FROM MenuItemImages WHERE menuItemId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionChoices WHERE groupId IN (SELECT id FROM MenuOptionGroups WHERE menuItemId = ?)').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionGroups WHERE menuItemId = ?').bind(id),
      ];
      imgs.forEach((url, idx) => {
        stmts.push(env.DB.prepare('INSERT INTO MenuItemImages (id, menuItemId, imageUrl, sortOrder) VALUES (?, ?, ?, ?)').bind(makeId('mii'), id, url, idx + 1));
      });
      ((payload.options as JsonObj[]) || []).forEach((g, gIdx) => {
        const gid = makeId('mog');
        stmts.push(env.DB.prepare('INSERT INTO MenuOptionGroups (id, menuItemId, name, type, sortOrder) VALUES (?, ?, ?, ?, ?)').bind(gid, id, String(g.name || 'Tùy chọn'), String(g.type || 'single'), gIdx + 1));
        ((g.choices as JsonObj[]) || []).forEach((c, cIdx) => {
          stmts.push(env.DB.prepare('INSERT INTO MenuOptionChoices (id, groupId, label, extraPrice, sortOrder) VALUES (?, ?, ?, ?, ?)').bind(makeId('moc'), gid, String(c.label || ''), Number(c.extraPrice || 0), cIdx + 1));
        });
      });
      await env.DB.batch(stmts);
      await logAudit(env, user, payload.id ? 'MENU_UPDATE' : 'MENU_CREATE', 'menu', id, `${payload.id ? 'Cập nhật' : 'Tạo'} món "${name}" (${formatVnd(price)})`, `category=${category}`, sid);
      return { ok: true, menu: await getAllMenuHydrated(env, sid) };
    }
    case 'deleteMenuItem': {
      if (requireGeneral()) return requireGeneral()!;
      const id = String(payload.id || '');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM MenuItemImages WHERE menuItemId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionChoices WHERE groupId IN (SELECT id FROM MenuOptionGroups WHERE menuItemId = ?)').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionGroups WHERE menuItemId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuItems WHERE id = ? AND storeId = ?').bind(id, sid),
      ]);
      await logAudit(env, user, 'MENU_DELETE', 'menu', id, `Xóa món ${id}`, '', sid);
      return { ok: true };
    }

    case 'saveWorkflow': {
      if (requireSuper()) return { ok: false, error: 'Chỉ Super Admin hệ thống mới có quyền thay đổi quy trình của quán.' };
      const now = nowIso();
      const id = String(payload.id || makeId('wf'));
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          'INSERT INTO Workflows (id, name, orderType, active, isDefault, storeId, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, orderType = excluded.orderType, active = excluded.active, isDefault = excluded.isDefault, updatedAt = excluded.updatedAt'
        ).bind(id, String(payload.name || ''), String(payload.orderType || 'dine_in'), payload.active !== false ? 1 : 0, payload.isDefault ? 1 : 0, sid, now),
        env.DB.prepare('DELETE FROM WorkflowStepChecklists WHERE workflowStepId IN (SELECT id FROM WorkflowSteps WHERE workflowId = ?)').bind(id),
        env.DB.prepare('DELETE FROM WorkflowSteps WHERE workflowId = ?').bind(id),
      ];
      ((payload.steps as JsonObj[]) || []).forEach((s, idx) => {
        const wfsId = makeId('wfs');
        stmts.push(
          env.DB.prepare('INSERT INTO WorkflowSteps (id, workflowId, stepId, name, stepOrder, enabled, slaMinutes) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .bind(wfsId, id, String(s.id || `step_${idx + 1}`), String(s.name || ''), Number(s.order || idx + 1), s.enabled !== false ? 1 : 0, Number(s.slaMinutes || 10))
        );
        ((s.checklist as string[]) || []).forEach((label, cIdx) => {
          stmts.push(env.DB.prepare('INSERT INTO WorkflowStepChecklists (id, workflowStepId, label, sortOrder) VALUES (?, ?, ?, ?)').bind(makeId('wfc'), wfsId, String(label), cIdx + 1));
        });
      });
      await env.DB.batch(stmts);
      await bumpOrdersVersion(env, 'workflow', `Cập nhật quy trình: ${String(payload.name || '')}`, sid);
      return { ok: true, workflows: await getAllWorkflowsHydrated(env, sid) };
    }

    case 'saveAnnouncement': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('ann'));
      await env.DB.prepare(
        'INSERT INTO Announcements (id, title, content, level, pinned, authorName, storeId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content, level = excluded.level, pinned = excluded.pinned, updatedAt = excluded.updatedAt'
      )
        .bind(id, String(payload.title || ''), String(payload.content || ''), String(payload.level || 'info'), payload.pinned ? 1 : 0, user.fullName, sid, now, now)
        .run();
      return { ok: true };
    }
    case 'deleteAnnouncement': {
      if (requireGeneral()) return requireGeneral()!;
      await env.DB.prepare('DELETE FROM Announcements WHERE id = ? AND storeId = ?').bind(String(payload.id || ''), sid).run();
      return { ok: true };
    }

    case 'saveSettings': {
      if (requireGeneral()) return requireGeneral()!;
      const keys = ['storeName', 'tagline', 'currency', 'dailyReportHour', 'slaCheckMinutes', 'skipEmptyReports', 'bankCode', 'bankAccountNo', 'bankAccountName'];
      const src = (payload.value && typeof payload.value === 'object' ? payload.value : payload) as JsonObj;
      for (const k of keys) {
        if (src[k] !== undefined) await setSetting(env, storeKey(sid, k), String(src[k]));
      }
      if (src.storeName) {
        await env.DB.prepare('UPDATE Stores SET name = ?, updatedAt = ? WHERE id = ?').bind(String(src.storeName), nowIso(), sid).run().catch(() => null);
      }
      return { ok: true, settings: await getStoreConfig(env, sid) };
    }

    case 'uploadFile': {
      if (requireGeneral()) return requireGeneral()!;
      const b64 = String(payload.base64Data || '').replace(/^data:[^;]+;base64,/, '');
      const mimeType = String(payload.mimeType || 'image/jpeg');
      const fileName = String(payload.fileName || `upload_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      if (env.MEDIA_BUCKET && env.MEDIA_PUBLIC_URL) {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const key = `${Date.now()}_${fileName}`;
        await env.MEDIA_BUCKET.put(key, bytes, { httpMetadata: { contentType: mimeType } });
        return { ok: true, url: `${env.MEDIA_PUBLIC_URL.replace(/\/$/, '')}/${key}`, fileId: key, fileName };
      }
      if (env.IMGBB_API_KEY) {
        const fd = new FormData();
        fd.append('image', b64);
        const r = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_API_KEY)}`, { method: 'POST', body: fd });
        const d = (await r.json()) as { success?: boolean; data?: { url?: string } };
        if (d.success && d.data?.url) return { ok: true, url: d.data.url, fileId: '', fileName };
      }
      // Dự phòng tích hợp sẵn: Lưu trực tiếp ảnh đã nén vào Cloudflare D1 (0đ, KHÔNG cần thẻ, KHÔNG cần API key!)
      // và phục vụ qua GET /media/:id với cache CDN vĩnh viễn.
      if (b64.length > 1_400_000) {
        return { ok: false, error: 'Ảnh quá lớn sau khi nén (tối đa ~1 MB). Vui lòng chọn ảnh nhỏ hơn.' };
      }
      await env.DB.prepare(
        'CREATE TABLE IF NOT EXISTS MediaFiles (id TEXT PRIMARY KEY, fileName TEXT, mimeType TEXT, dataBase64 TEXT, createdAt TEXT)'
      ).run();
      const mediaId = makeId('img');
      await env.DB.prepare(
        'INSERT INTO MediaFiles (id, fileName, mimeType, dataBase64, createdAt) VALUES (?, ?, ?, ?, ?)'
      )
        .bind(mediaId, fileName, mimeType, b64, nowIso())
        .run();
      const baseOrigin = workerOrigin || '';
      const mediaUrl = baseOrigin ? `${baseOrigin}/media/${mediaId}` : `/media/${mediaId}`;
      return { ok: true, url: mediaUrl, fileId: mediaId, fileName };
    }

    // Users & RBAC (tách biệt theo quán sid)
    case 'createUser': {
      if (requireAdmin()) return requireAdmin()!;
      const now = nowIso();
      const id = makeId('usr');
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) return { ok: false, error: 'Vui lòng nhập tài khoản đăng nhập.' };
      const dup = await env.DB.prepare('SELECT id FROM Users WHERE lower(email) = ?').bind(email).first();
      if (dup) return { ok: false, error: `Tài khoản "${email}" đã tồn tại trên hệ thống. Vui lòng chọn tên khác.` };
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const hourlyRate = Math.max(0, Number(payload.hourlyRate || 0));
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare('INSERT INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, storeId, isSuperAdmin, isOnShift, hourlyRate, lastCheckInAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)')
          .bind(id, email, String(payload.fullName || ''), String(payload.department || 'Nhân viên'), await hashPassword(env, String(payload.password || 'Staff@123')), String(payload.status || 'active'), String(payload.rolePreset || 'kitchen'), perms.manageGeneral ? 1 : 0, perms.adminAccounts ? 1 : 0, sid, hourlyRate, '', now, now),
      ];
      for (const st of perms.steps || []) stmts.push(env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, st));
      await env.DB.batch(stmts);
      await logAudit(env, user, 'USER_CREATE', 'user', id, `Tạo tài khoản ${String(payload.fullName || email)} (${hourlyRate > 0 ? formatVnd(hourlyRate) + '/giờ' : 'chưa đặt lương'})`, '', sid);
      return { ok: true, users: await getAllUsersHydrated(env, sid) };
    }

    case 'updateUserAccess': {
      if (requireAdmin()) return requireAdmin()!;
      const id = String(payload.userId || payload.id || '');
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const newPass = String(payload.password || payload.newPassword || '').trim();
      const newHash = newPass.length >= 6 ? await hashPassword(env, newPass) : null;
      const hourlyRateVal = payload.hourlyRate !== undefined ? Math.max(0, Number(payload.hourlyRate || 0)) : null;
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare('UPDATE Users SET email = COALESCE(?, email), fullName = COALESCE(?, fullName), department = COALESCE(?, department), status = COALESCE(?, status), rolePreset = COALESCE(?, rolePreset), passwordHash = COALESCE(?, passwordHash), hourlyRate = COALESCE(?, hourlyRate), permManageGeneral = ?, permAdminAccounts = ?, updatedAt = ? WHERE id = ? AND storeId = ?')
          .bind(payload.email ? String(payload.email).trim().toLowerCase() : null, payload.fullName || null, payload.department || null, payload.status || null, payload.rolePreset || null, newHash, hourlyRateVal, perms.manageGeneral ? 1 : 0, perms.adminAccounts ? 1 : 0, nowIso(), id, sid),
        env.DB.prepare('DELETE FROM UserStepPermissions WHERE userId = ?').bind(id),
      ];
      for (const st of perms.steps || []) stmts.push(env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, st));
      const hasAnyPerm = Boolean(perms.manageGeneral || perms.adminAccounts || (perms.steps && perms.steps.length > 0));
      if ((payload.status && String(payload.status) !== 'active') || !hasAnyPerm) {
        stmts.push(env.DB.prepare('DELETE FROM Sessions WHERE userId = ?').bind(id));
      }
      await env.DB.batch(stmts);
      await logAudit(env, user, 'USER_UPDATE', 'user', id, `Cập nhật tài khoản / lương ${String(payload.fullName || id)}`, '', sid);
      return { ok: true, users: await getAllUsersHydrated(env, sid) };
    }

    case 'checkInShift': {
      const now = nowIso();
      const isManager = user.isSuperAdmin || user.permissions.adminAccounts || user.permissions.manageGeneral;
      const gps = await getStoreGpsSettings(env, user.storeId);
      let checkInNote = String(payload.note || '');
      if (gps.enabled && !isManager) {
        const lat = Number(payload.lat);
        const lng = Number(payload.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
          return {
            ok: false,
            error: 'Chưa bật vị trí (GPS). Vui lòng bật vị trí trên điện thoại để check-in!',
          };
        }
        const dist = Math.round(haversineMeters(lat, lng, gps.lat, gps.lng));
        if (dist > gps.radius) {
          return {
            ok: false,
            error: `Bạn chưa đến quán (đang cách quán ${dist}m, cho phép tối đa ${gps.radius}m).`,
          };
        }
        checkInNote = checkInNote ? `${checkInNote} • GPS ${dist}m` : `GPS ${dist}m`;
      }
      const existingOpen = await env.DB.prepare(
        "SELECT id FROM AttendanceLogs WHERE userId = ? AND storeId = ? AND (checkOutAt IS NULL OR checkOutAt = '') LIMIT 1"
      ).bind(user.id, user.storeId).first<{ id: string }>();
      if (!existingOpen) {
        const logId = makeId('att');
        await env.DB.batch([
          env.DB.prepare(
            'INSERT INTO AttendanceLogs (id, userId, storeId, checkInAt, checkOutAt, durationMinutes, hourlyRate, earnedAmount, note, updatedAt) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?)'
          ).bind(logId, user.id, user.storeId, now, '', Number(user.hourlyRate || 0), checkInNote, now),
          env.DB.prepare("UPDATE Users SET isOnShift = 1, lastCheckInAt = ?, outOfRangeSince = '', lastInRangeAt = ?, updatedAt = ? WHERE id = ?").bind(now, now, now, user.id),
        ]);
      } else {
        await env.DB.prepare("UPDATE Users SET isOnShift = 1, outOfRangeSince = '', lastInRangeAt = ?, updatedAt = ? WHERE id = ?").bind(now, now, user.id).run();
      }
      await logAudit(env, user, 'SHIFT_CHECKIN', 'user', user.id, `${user.fullName} đã Check-in vào ca${checkInNote ? ` (${checkInNote})` : ''}`, '', user.storeId);
      const refreshed = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(user.id).first<JsonObj>();
      return { ok: true, user: refreshed ? await hydrateUser(env, refreshed) : user };
    }

    case 'checkOutShift': {
      const now = nowIso();
      const nowMs = new Date(now).getTime();
      const isManualOut = Boolean(payload.isManualOut);
      const manualReason = String(payload.manualReason || '').trim();
      const manualCheckOutAtRaw = String(payload.manualCheckOutAt || '').trim();
      const openRow = await env.DB.prepare(
        "SELECT * FROM AttendanceLogs WHERE userId = ? AND storeId = ? AND (checkOutAt IS NULL OR checkOutAt = '') ORDER BY checkInAt DESC LIMIT 1"
      ).bind(user.id, user.storeId).first<JsonObj>();
      let durationMinutes = 0;
      let earnedAmount = 0;
      let finalOutIso = now;
      if (openRow) {
        const inMs = new Date(String(openRow.checkInAt)).getTime();
        let outMs = nowMs;
        if (isManualOut && manualCheckOutAtRaw) {
          const parsedManual = new Date(manualCheckOutAtRaw).getTime();
          if (Number.isFinite(parsedManual) && parsedManual > inMs && parsedManual <= nowMs) {
            outMs = parsedManual;
          }
        }
        finalOutIso = new Date(outMs).toISOString();
        durationMinutes = Math.max(1, Math.round((outMs - inMs) / 60000));
        const rate = Math.max(0, Number(openRow.hourlyRate || user.hourlyRate || 0));
        earnedAmount = Math.round((durationMinutes / 60) * rate);

        const rawNote = String(payload.note || '').trim();
        const manualTimeLabel = isManualOut
          ? new Date(outMs).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Ho_Chi_Minh',
            })
          : '';
        const manualTag = isManualOut
          ? `[NHẬP TAY • NGOÀI QUÁN] Giờ tan ca: ${manualTimeLabel} • Lý do: ${manualReason || 'Quên bấm tan ca'}`
          : '';
        const existingNote = String(openRow.note || '').trim();
        const finalNote = [existingNote, rawNote, manualTag].filter(Boolean).join(' | ');
        await env.DB.batch([
          env.DB.prepare(
            'UPDATE AttendanceLogs SET checkOutAt = ?, durationMinutes = ?, hourlyRate = ?, earnedAmount = ?, note = ?, updatedAt = ? WHERE id = ?'
          ).bind(finalOutIso, durationMinutes, rate, earnedAmount, finalNote, now, String(openRow.id)),
          env.DB.prepare("UPDATE Users SET isOnShift = 0, outOfRangeSince = '', updatedAt = ? WHERE id = ?").bind(now, user.id),
        ]);
      } else {
        await env.DB.prepare("UPDATE Users SET isOnShift = 0, outOfRangeSince = '', updatedAt = ? WHERE id = ?").bind(now, user.id).run();
      }
      await logAudit(
        env,
        user,
        isManualOut ? 'SHIFT_MANUAL_CHECKOUT' : 'SHIFT_CHECKOUT',
        'user',
        user.id,
        isManualOut
          ? `${user.fullName} tự nhập giờ tan ca ngoài quán (${durationMinutes} phút • ${formatVnd(earnedAmount)} • Lý do: ${manualReason || 'Quên bấm tan ca'})`
          : `${user.fullName} tan ca (${durationMinutes} phút • ${formatVnd(earnedAmount)})`,
        '',
        user.storeId
      );
      if (isManualOut) {
        const appBase = env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : '';
        await broadcastWebPush(
          env,
          'issue',
          {
            title: `⚠️ Nhân viên nhập tay giờ tan ca • ${user.fullName}`,
            body: `Lý do: ${manualReason || 'Quên bấm tan ca'} (${durationMinutes} phút • ${formatVnd(earnedAmount)}). Bấm để kiểm tra.`,
            tag: `manual-out-${user.id}`,
            url: `${appBase}/?tab=payroll`,
          },
          undefined,
          user.storeId,
          true
        ).catch(() => null);
      }
      const refreshed = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(user.id).first<JsonObj>();
      return {
        ok: true,
        user: refreshed ? await hydrateUser(env, refreshed) : user,
        durationMinutes,
        earnedAmount,
        checkOutAt: finalOutIso,
      };
    }

    case 'reportShiftLocation': {
      const gps = await getStoreGpsSettings(env, user.storeId);
      if (!gps.enabled || !user.isOnShift) {
        return { ok: true, skipped: true, inRange: true, autoCheckedOut: false };
      }
      const isManager = user.isSuperAdmin || user.permissions.adminAccounts || user.permissions.manageGeneral;
      if (isManager) {
        return { ok: true, skipped: true, inRange: true, autoCheckedOut: false };
      }
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        return { ok: false, error: 'Tọa độ GPS không hợp lệ' };
      }
      const dist = Math.round(haversineMeters(lat, lng, gps.lat, gps.lng));
      const now = nowIso();
      if (dist <= gps.radius) {
        await env.DB.prepare("UPDATE Users SET outOfRangeSince = '', lastInRangeAt = ?, updatedAt = ? WHERE id = ?").bind(now, now, user.id).run();
        return { ok: true, inRange: true, distance: dist, radius: gps.radius, minutesOut: 0, autoCheckedOut: false };
      }
      // Đang ở ngoài phạm vi quán
      const userRow = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(user.id).first<JsonObj>();
      const outSince = String(userRow?.outOfRangeSince || '').trim();
      const lastInRange = String(userRow?.lastInRangeAt || userRow?.lastCheckInAt || '').trim();

      // Mốc thời gian tính rời quán: ưu tiên outOfRangeSince (nếu đã ghi nhận rời quán trước đó);
      // nếu người dùng đóng app lúc 5h30 về nhà rồi khuya mới mở lại, lấy mốc cuối còn ở quán (từ FE hoặc DB)
      // để CHỐT GIỜ TAN CA đúng lúc 5h30 chứ không tính dư tới khuya!
      const clientOutSince = String(payload.outOfRangeSince || '').trim();
      const clientLastIn = String(payload.lastInRangeAt || '').trim();
      const nowMs = Date.now();
      const validIso = (s: string) => {
        if (!s) return '';
        const ms = new Date(s).getTime();
        return Number.isFinite(ms) && ms <= nowMs ? s : '';
      };
      const effectiveOutIso =
        validIso(outSince) ||
        validIso(clientOutSince) ||
        validIso(clientLastIn) ||
        validIso(lastInRange) ||
        now;
      const elapsedMin = (nowMs - new Date(effectiveOutIso).getTime()) / 60000;

      if (elapsedMin >= 15 && userRow) {
        const result = await performAutoCheckOut(
          env,
          userRow,
          `Tự động kết thúc ca (cách quán ${dist}m quá 15 phút)`,
          effectiveOutIso
        );
        const refreshed = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(user.id).first<JsonObj>();
        return {
          ok: true,
          inRange: false,
          distance: dist,
          radius: gps.radius,
          minutesOut: Math.floor(elapsedMin),
          autoCheckedOut: true,
          checkOutAt: result.checkOutAt,
          durationMinutes: result.durationMinutes,
          earnedAmount: result.earnedAmount,
          user: refreshed ? await hydrateUser(env, refreshed) : undefined,
        };
      }

      if (!outSince) {
        await env.DB.prepare('UPDATE Users SET outOfRangeSince = ?, updatedAt = ? WHERE id = ?').bind(now, now, user.id).run();
        return { ok: true, inRange: false, distance: dist, radius: gps.radius, minutesOut: 0, outOfRangeSince: now, autoCheckedOut: false };
      }
      return {
        ok: true,
        inRange: false,
        distance: dist,
        radius: gps.radius,
        minutesOut: Math.max(0, Math.floor(elapsedMin)),
        outOfRangeSince: outSince,
        autoCheckedOut: false,
      };
    }

    case 'saveStoreGpsSettings': {
      if (requireAdmin()) return requireAdmin()!;
      const enable = payload.enabled !== false;
      const radiusRaw = Number(payload.radius ?? 150);
      const radius = Number.isFinite(radiusRaw) ? Math.min(1000, Math.max(50, Math.round(radiusRaw))) : 150;
      if (!enable) {
        await setSetting(env, storeKey(sid, 'gpsEnabled'), '0');
        await logAudit(env, user, 'PAYROLL_GPS_SAVE', 'settings', sid, 'Tắt chấm công theo tọa độ GPS', '', sid);
        return { ok: true, gps: await getStoreGpsSettings(env, sid) };
      }
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
        return { ok: false, error: 'Tọa độ GPS chưa hợp lệ. Vui lòng bấm lấy tọa độ lại!' };
      }
      await Promise.all([
        setSetting(env, storeKey(sid, 'gpsEnabled'), '1'),
        setSetting(env, storeKey(sid, 'gpsLat'), String(lat)),
        setSetting(env, storeKey(sid, 'gpsLng'), String(lng)),
        setSetting(env, storeKey(sid, 'gpsRadius'), String(radius)),
      ]);
      await logAudit(
        env,
        user,
        'PAYROLL_GPS_SAVE',
        'settings',
        sid,
        `Bật chấm công GPS (${lat.toFixed(6)}, ${lng.toFixed(6)} • bán kính ${radius}m)`,
        '',
        sid
      );
      return { ok: true, gps: { enabled: true, lat, lng, radius } };
    }

    case 'getAttendanceSummary': {
      const month = String(payload.month || nowIso().slice(0, 7)); // YYYY-MM
      const isManager = user.isSuperAdmin || user.permissions.adminAccounts || user.permissions.manageGeneral;
      const targetStore = sid;
      const likeMonth = `${month}%`;
      const [logsRes, usersList, payRecordsRes, payDayRow, payNoteRow, gps] = await Promise.all([
        isManager
          ? env.DB.prepare('SELECT * FROM AttendanceLogs WHERE storeId = ? AND checkInAt LIKE ? ORDER BY checkInAt DESC LIMIT 500').bind(targetStore, likeMonth).all<JsonObj>()
          : env.DB.prepare('SELECT * FROM AttendanceLogs WHERE storeId = ? AND userId = ? AND checkInAt LIKE ? ORDER BY checkInAt DESC LIMIT 200').bind(targetStore, user.id, likeMonth).all<JsonObj>(),
        getAllUsersHydrated(env, targetStore),
        env.DB.prepare('SELECT * FROM PayrollRecords WHERE storeId = ? AND month = ?').bind(targetStore, month).all<JsonObj>().catch(() => ({ results: [] as JsonObj[] })),
        env.DB.prepare('SELECT value FROM Settings WHERE key = ?').bind(storeKey(targetStore, 'payDay')).first<{ value: string }>().catch(() => null),
        env.DB.prepare('SELECT value FROM Settings WHERE key = ?').bind(storeKey(targetStore, 'payrollNote')).first<{ value: string }>().catch(() => null),
        getStoreGpsSettings(env, targetStore),
      ]);
      const uMap = new Map(usersList.map((u) => [u.id, u]));
      const pMap = new Map((payRecordsRes.results || []).map((r) => [String(r.userId), r]));
      const logs = (logsRes.results || []).map((r) => {
        const emp = uMap.get(String(r.userId));
        return {
          id: String(r.id),
          userId: String(r.userId),
          storeId: String(r.storeId),
          checkInAt: String(r.checkInAt || ''),
          checkOutAt: String(r.checkOutAt || ''),
          durationMinutes: Number(r.durationMinutes || 0),
          hourlyRate: Number(r.hourlyRate || emp?.hourlyRate || 0),
          earnedAmount: Number(r.earnedAmount || 0),
          note: String(r.note || ''),
          updatedAt: String(r.updatedAt || ''),
          fullName: emp?.fullName || 'Nhân viên',
          email: emp?.email || '',
        };
      });
      const summaryMap = new Map<string, {
        userId: string;
        fullName: string;
        email: string;
        isOnShift: boolean;
        hourlyRate: number;
        shifts: number;
        totalMinutes: number;
        totalEarned: number;
        bonus: number;
        deduction: number;
        finalAmount: number;
        payStatus: 'paid' | 'unpaid';
        paidAt: string;
        payNote: string;
      }>();
      for (const emp of isManager ? usersList : usersList.filter((u) => u.id === user.id)) {
        const rec = pMap.get(emp.id);
        summaryMap.set(emp.id, {
          userId: emp.id,
          fullName: emp.fullName,
          email: emp.email,
          isOnShift: emp.isOnShift,
          hourlyRate: emp.hourlyRate,
          shifts: 0,
          totalMinutes: 0,
          totalEarned: 0,
          bonus: Number(rec?.bonus || 0),
          deduction: Number(rec?.deduction || 0),
          finalAmount: 0,
          payStatus: rec && String(rec.status) === 'paid' ? 'paid' : 'unpaid',
          paidAt: String(rec?.paidAt || ''),
          payNote: String(rec?.note || ''),
        });
      }
      for (const l of logs) {
        const cur = summaryMap.get(l.userId);
        if (!cur) continue;
        cur.shifts += 1;
        cur.totalMinutes += l.durationMinutes;
        cur.totalEarned += l.earnedAmount;
      }
      const staffSummary = Array.from(summaryMap.values()).map((row) => ({
        ...row,
        finalAmount: Math.max(0, row.totalEarned + row.bonus - row.deduction),
      }));
      return {
        ok: true,
        month,
        payDay: Math.min(31, Math.max(1, Number(payDayRow?.value || 5))),
        payrollNote: String(payNoteRow?.value || ''),
        gps,
        logs,
        staffSummary,
      };
    }

    case 'savePayrollSettings': {
      if (requireAdmin()) return requireAdmin()!;
      const payDay = Math.min(31, Math.max(1, Math.floor(Number(payload.payDay || 5))));
      const payrollNote = String(payload.payrollNote || '').trim();
      await Promise.all([
        setSetting(env, storeKey(sid, 'payDay'), String(payDay)),
        setSetting(env, storeKey(sid, 'payrollNote'), payrollNote),
      ]);
      await logAudit(env, user, 'PAYROLL_SETTINGS_SAVE', 'settings', sid, `Cập nhật ngày trả lương: ngày ${payDay} hàng tháng`, '', sid);
      return { ok: true, payDay, payrollNote };
    }

    case 'updateStaffHourlyRate': {
      if (requireAdmin()) return requireAdmin()!;
      const targetUserId = String(payload.userId || '').trim();
      const hourlyRate = Math.max(0, Math.round(Number(payload.hourlyRate || 0)));
      const recalcMonth = String(payload.month || '').trim();
      const shouldRecalc = Boolean(payload.recalcMonth);
      if (!targetUserId) return { ok: false, error: 'Thiếu mã nhân viên.' };

      const emp = await env.DB.prepare('SELECT id, fullName FROM Users WHERE id = ? AND storeId = ?')
        .bind(targetUserId, sid)
        .first<{ id: string; fullName: string }>();
      if (!emp) return { ok: false, error: 'Không tìm thấy nhân viên trong quán này.' };

      const now = nowIso();
      await env.DB.prepare('UPDATE Users SET hourlyRate = ?, updatedAt = ? WHERE id = ? AND storeId = ?')
        .bind(hourlyRate, now, targetUserId, sid)
        .run();

      let updatedShifts = 0;
      if (shouldRecalc && /^\d{4}-\d{2}$/.test(recalcMonth)) {
        const res = await env.DB.prepare(
          `UPDATE AttendanceLogs
           SET hourlyRate = ?,
               earnedAmount = CASE WHEN checkOutAt != '' AND durationMinutes > 0 THEN ROUND((durationMinutes / 60.0) * ?) ELSE 0 END,
               updatedAt = ?
           WHERE storeId = ? AND userId = ? AND checkInAt LIKE ?`
        )
          .bind(hourlyRate, hourlyRate, now, sid, targetUserId, `${recalcMonth}%`)
          .run();
        updatedShifts = Number((res as { meta?: { changes?: number } }).meta?.changes || 0);
      }

      await logAudit(
        env,
        user,
        'USER_RATE_UPDATE',
        'user',
        targetUserId,
        `Cập nhật lương giờ cho ${emp.fullName}: ${formatVnd(hourlyRate)}/giờ${updatedShifts > 0 ? ` (tính lại ${updatedShifts} ca)` : ''}`,
        '',
        sid
      );
      return { ok: true, userId: targetUserId, hourlyRate, updatedShifts };
    }

    case 'markPayrollPaid': {
      if (requireAdmin()) return requireAdmin()!;
      const empId = String(payload.userId || '');
      const month = String(payload.month || nowIso().slice(0, 7));
      const baseAmount = Math.max(0, Number(payload.baseAmount || 0));
      const bonus = Math.max(0, Number(payload.bonus || 0));
      const deduction = Math.max(0, Number(payload.deduction || 0));
      const finalAmount = Math.max(0, baseAmount + bonus - deduction);
      const status = String(payload.status || 'paid') === 'unpaid' ? 'unpaid' : 'paid';
      const note = String(payload.note || '').trim();
      const now = nowIso();
      await env.DB.prepare(
        `INSERT INTO PayrollRecords (id, storeId, userId, month, baseAmount, bonus, deduction, finalAmount, status, paidAt, note, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(storeId, userId, month) DO UPDATE SET
           baseAmount = excluded.baseAmount,
           bonus = excluded.bonus,
           deduction = excluded.deduction,
           finalAmount = excluded.finalAmount,
           status = excluded.status,
           paidAt = excluded.paidAt,
           note = excluded.note,
           updatedAt = excluded.updatedAt`
      )
        .bind(makeId('pay'), sid, empId, month, baseAmount, bonus, deduction, finalAmount, status, status === 'paid' ? now : '', note, now)
        .run();
      await logAudit(
        env,
        user,
        status === 'paid' ? 'PAYROLL_MARK_PAID' : 'PAYROLL_MARK_UNPAID',
        'payroll',
        empId,
        `${status === 'paid' ? 'Chốt trả lương' : 'Hủy trạng thái trả lương'} tháng ${month}: ${formatVnd(finalAmount)}`,
        note,
        sid
      );
      return { ok: true };
    }

    case 'deleteUser': {
      if (requireAdmin()) return requireAdmin()!;
      const id = String(payload.userId || payload.id || '');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM UserStepPermissions WHERE userId = ?').bind(id),
        env.DB.prepare('DELETE FROM Sessions WHERE userId = ?').bind(id),
        env.DB.prepare('DELETE FROM Users WHERE id = ? AND storeId = ?').bind(id, sid),
      ]);
      return { ok: true, users: await getAllUsersHydrated(env, sid) };
    }

    // Web Push Notifications (PWA — iOS/Android/Desktop)
    case 'getVapidPublicKey':
      return { ok: true, publicKey: env.VAPID_PUBLIC_KEY || '' };

    case 'savePushSubscription': {
      await ensurePushTable(env);
      const sub = (payload.subscription || {}) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      const endpoint = String(sub.endpoint || '').trim();
      const p256dh = String(sub.keys?.p256dh || '').trim();
      const auth = String(sub.keys?.auth || '').trim();
      if (!endpoint || !p256dh || !auth) return { ok: false, error: 'Thông tin đăng ký thông báo không hợp lệ.' };
      const deviceLabel = String(payload.deviceLabel || `${user.fullName}`).slice(0, 120);
      const now = nowIso();
      await env.DB.prepare(
        `INSERT INTO PushSubscriptions (endpoint, userId, storeId, p256dh, auth, deviceLabel, notifyNewOrder, notifyStep, notifyIssue, notifyReport, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           userId = excluded.userId,
           storeId = excluded.storeId,
           p256dh = excluded.p256dh,
           auth = excluded.auth,
           deviceLabel = excluded.deviceLabel,
           notifyNewOrder = excluded.notifyNewOrder,
           notifyStep = excluded.notifyStep,
           notifyIssue = excluded.notifyIssue,
           notifyReport = excluded.notifyReport,
           updatedAt = excluded.updatedAt`
      )
        .bind(
          endpoint,
          user.id,
          user.storeId,
          p256dh,
          auth,
          deviceLabel,
          payload.notifyNewOrder !== false ? 1 : 0,
          payload.notifyStep !== false ? 1 : 0,
          payload.notifyIssue !== false ? 1 : 0,
          payload.notifyReport !== false ? 1 : 0,
          now,
          now
        )
        .run();
      return { ok: true, endpoint };
    }

    case 'deletePushSubscription': {
      await ensurePushTable(env);
      const endpoint = String(payload.endpoint || '').trim();
      if (!endpoint) return { ok: false, error: 'Thiếu endpoint.' };
      await env.DB.prepare('DELETE FROM PushSubscriptions WHERE endpoint = ?').bind(endpoint).run();
      return { ok: true };
    }

    case 'listPushSubscriptions': {
      await ensurePushTable(env);
      const { results } = await env.DB.prepare(
        'SELECT endpoint, userId, deviceLabel, notifyNewOrder, notifyStep, notifyIssue, notifyReport, createdAt, updatedAt FROM PushSubscriptions WHERE storeId = ? ORDER BY updatedAt DESC'
      ).bind(sid).all<JsonObj>();
      return {
        ok: true,
        vapidPublicKey: env.VAPID_PUBLIC_KEY || '',
        pushSubscriptions: results.map((s) => ({
          endpoint: String(s.endpoint),
          userId: String(s.userId || ''),
          deviceLabel: String(s.deviceLabel || 'Thiết bị'),
          notifyNewOrder: toBool(s.notifyNewOrder),
          notifyStep: toBool(s.notifyStep),
          notifyIssue: toBool(s.notifyIssue),
          notifyReport: toBool(s.notifyReport),
          createdAt: String(s.createdAt || ''),
          updatedAt: String(s.updatedAt || ''),
        })),
      };
    }

    case 'sendTestPush': {
      await ensurePushTable(env);
      const endpoint = String(payload.endpoint || '').trim();
      const targetMsg = {
        title: '🔔 OrderQR — Thử thông báo thành công!',
        body: `Thiết bị của ${user.fullName} đã nhận được thông báo đẩy nền.`,
        tag: 'orderqr-test',
        url: `${env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : ''}/?tab=orders`,
      };
      if (endpoint) {
        const sub = await env.DB.prepare('SELECT * FROM PushSubscriptions WHERE endpoint = ? AND storeId = ?').bind(endpoint, sid).first<PushSubRow>();
        if (!sub) return { ok: false, error: 'Không tìm thấy thiết bị này trong quán. Vui lòng bật lại thông báo.' };
        const res = await sendSingleWebPush(env, sub, targetMsg);
        return res.ok
          ? { ok: true, sentCount: 1 }
          : { ok: false, error: res.error || 'Gửi thử thất bại (thiết bị đã hủy quyền hoặc hết hạn).' };
      }
      const { results: allSubs } = await env.DB.prepare('SELECT * FROM PushSubscriptions WHERE storeId = ?').bind(sid).all<PushSubRow>();
      if (!allSubs.length) return { ok: false, error: 'Quán này chưa có thiết bị nào đang bật thông báo.' };
      const results = await Promise.all(allSubs.map((s) => sendSingleWebPush(env, s, targetMsg)));
      const sentCount = results.filter((r) => r.ok).length;
      if (sentCount > 0) return { ok: true, sentCount };
      const firstErr = results.find((r) => !r.ok)?.error;
      return { ok: false, error: firstErr || 'Không gửi được thông báo tới thiết bị nào.' };
    }

    // Super Admin — Quản lý nhiều quán (Multi-Tenant SaaS)
    case 'listStores': {
      if (requireSuper()) return requireSuper()!;
      const [storesRes, uCntRes, mCntRes, oCntRes, tCntRes] = await Promise.all([
        env.DB.prepare('SELECT * FROM Stores ORDER BY createdAt ASC').all<JsonObj>(),
        env.DB.prepare('SELECT storeId, COUNT(*) AS c FROM Users GROUP BY storeId').all<{ storeId: string; c: number }>(),
        env.DB.prepare('SELECT storeId, COUNT(*) AS c FROM MenuItems GROUP BY storeId').all<{ storeId: string; c: number }>(),
        env.DB.prepare('SELECT storeId, COUNT(*) AS c FROM Orders GROUP BY storeId').all<{ storeId: string; c: number }>(),
        env.DB.prepare('SELECT storeId, COUNT(*) AS c FROM Tables GROUP BY storeId').all<{ storeId: string; c: number }>(),
      ]);
      const toMap = (rows: { storeId: string; c: number }[]) => new Map(rows.map((r) => [String(r.storeId || DEFAULT_STORE_ID), Number(r.c || 0)]));
      const uM = toMap(uCntRes.results);
      const mM = toMap(mCntRes.results);
      const oM = toMap(oCntRes.results);
      const tM = toMap(tCntRes.results);
      return {
        ok: true,
        stores: storesRes.results.map((s) => {
          const id = String(s.id);
          return {
            id,
            slug: String(s.slug),
            name: String(s.name),
            ownerName: String(s.ownerName || ''),
            ownerPhone: String(s.ownerPhone || ''),
            status: String(s.status || 'active'),
            plan: String(s.plan || 'pro'),
            expiresAt: String(s.expiresAt || ''),
            features: parseStoreFeatures(s.featuresJson),
            workflowPreset: String(s.workflowPreset || 'standard'),
            createdAt: String(s.createdAt || ''),
            updatedAt: String(s.updatedAt || ''),
            counts: {
              users: uM.get(id) || 0,
              menu: mM.get(id) || 0,
              orders: oM.get(id) || 0,
              tables: tM.get(id) || 0,
            },
          };
        }),
      };
    }

    case 'createStore': {
      if (requireSuper()) return requireSuper()!;
      const name = String(payload.name || '').trim();
      const rawSlug = String(payload.slug || name)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const ownerUsername = String(payload.ownerUsername || '').trim().toLowerCase();
      const ownerPassword = String(payload.ownerPassword || '123456').trim();
      if (!name) return { ok: false, error: 'Vui lòng nhập tên quán.' };
      if (!rawSlug || rawSlug === 'default') return { ok: false, error: 'Mã đường dẫn (slug) quán không hợp lệ.' };
      if (!ownerUsername) return { ok: false, error: 'Vui lòng nhập tài khoản đăng nhập cho chủ quán.' };
      if (ownerPassword.length < 6) return { ok: false, error: 'Mật khẩu chủ quán tối thiểu 6 ký tự.' };

      const dupSlug = await env.DB.prepare('SELECT id FROM Stores WHERE lower(slug) = ?').bind(rawSlug).first();
      if (dupSlug) return { ok: false, error: `Mã quán "${rawSlug}" đã tồn tại. Vui lòng chọn mã khác.` };
      const dupUser = await env.DB.prepare('SELECT id FROM Users WHERE lower(email) = ?').bind(ownerUsername).first();
      if (dupUser) return { ok: false, error: `Tài khoản "${ownerUsername}" đã tồn tại. Vui lòng chọn tên đăng nhập khác.` };

      const now = nowIso();
      const newStoreId = makeId('st');
      const ownerId = makeId('usr');
      const wfDiId = makeId('wf_di');
      const wfTaId = makeId('wf_ta');
      const ownerPassHash = await hashPassword(env, ownerPassword);
      const shortPrefix = newStoreId.slice(-4).toUpperCase();
      const features = parseStoreFeatures(payload.features);
      const workflowPreset = String(payload.workflowPreset || 'standard');
      const presetSteps = getPresetSteps(workflowPreset);

      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          'INSERT INTO Stores (id, slug, name, ownerName, ownerPhone, status, plan, expiresAt, featuresJson, workflowPreset, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          newStoreId,
          rawSlug,
          name,
          String(payload.ownerName || `Chủ ${name}`),
          String(payload.ownerPhone || ''),
          'active',
          String(payload.plan || '1y'),
          String(payload.expiresAt || ''),
          JSON.stringify(features),
          workflowPreset,
          now,
          now
        ),
        env.DB.prepare(
          'INSERT INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, storeId, isSuperAdmin, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 0, ?, ?)'
        ).bind(ownerId, ownerUsername, String(payload.ownerName || `Chủ ${name}`), 'Chủ quán', ownerPassHash, 'active', 'manager', newStoreId, now, now),
        ...presetSteps.map((s) =>
          env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), ownerId, s.id)
        ),
        // Quy trình mặc định riêng cho quán mới theo lựa chọn của Super Admin
        env.DB.prepare('INSERT INTO Workflows (id, name, orderType, active, isDefault, storeId, updatedAt) VALUES (?, ?, ?, 1, 1, ?, ?)').bind(wfDiId, 'Tại bàn', 'dine_in', newStoreId, now),
        ...presetSteps.map((s) =>
          env.DB.prepare('INSERT INTO WorkflowSteps (id, workflowId, stepId, name, stepOrder, enabled, slaMinutes) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(makeId('wfs'), wfDiId, s.id, s.name, s.order, s.sla)
        ),
        env.DB.prepare('INSERT INTO Workflows (id, name, orderType, active, isDefault, storeId, updatedAt) VALUES (?, ?, ?, 1, 0, ?, ?)').bind(wfTaId, 'Mang đi', 'takeaway', newStoreId, now),
        ...presetSteps.map((s) =>
          env.DB.prepare('INSERT INTO WorkflowSteps (id, workflowId, stepId, name, stepOrder, enabled, slaMinutes) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(makeId('wfs'), wfTaId, s.id, s.name, s.order, s.sla)
        ),
        // 2 loại thực đơn mặc định & 3 bàn mẫu riêng biệt
        env.DB.prepare('INSERT INTO MenuCategories (id, name, sortOrder, description, storeId, updatedAt) VALUES (?, ?, 1, ?, ?, ?)').bind(makeId('cat'), 'Đồ uống', 'Trà, cà phê, nước ngọt', newStoreId, now),
        env.DB.prepare('INSERT INTO MenuCategories (id, name, sortOrder, description, storeId, updatedAt) VALUES (?, ?, 2, ?, ?, ?)').bind(makeId('cat'), 'Món chính', 'Món ăn chính của quán', newStoreId, now),
        env.DB.prepare('INSERT INTO Tables (id, code, name, area, capacity, status, activeOrderId, storeId, updatedAt) VALUES (?, ?, ?, ?, 4, ?, ?, ?, ?)').bind(makeId('tbl'), `${shortPrefix}-B01`, 'Bàn 01', 'Tầng 1', 'available', '', newStoreId, now),
        env.DB.prepare('INSERT INTO Tables (id, code, name, area, capacity, status, activeOrderId, storeId, updatedAt) VALUES (?, ?, ?, ?, 4, ?, ?, ?, ?)').bind(makeId('tbl'), `${shortPrefix}-B02`, 'Bàn 02', 'Tầng 1', 'available', '', newStoreId, now),
        env.DB.prepare('INSERT INTO Tables (id, code, name, area, capacity, status, activeOrderId, storeId, updatedAt) VALUES (?, ?, ?, ?, 6, ?, ?, ?, ?)').bind(makeId('tbl'), `${shortPrefix}-B03`, 'Bàn 03', 'Tầng 1', 'available', '', newStoreId, now),
      ];
      await env.DB.batch(stmts);
      await setSetting(env, storeKey(newStoreId, 'storeName'), name);
      return {
        ok: true,
        store: { id: newStoreId, slug: rawSlug, name, ownerUsername, ownerPassword },
      };
    }

    case 'updateStore': {
      if (requireSuper()) return requireSuper()!;
      const id = String(payload.id || '');
      if (!id) return { ok: false, error: 'Thiếu mã quán.' };
      const featuresStr = Array.isArray(payload.features) ? JSON.stringify(payload.features.map((x) => String(x))) : null;
      const wfPreset = payload.workflowPreset ? String(payload.workflowPreset) : null;
      await env.DB.prepare(
        'UPDATE Stores SET name = COALESCE(?, name), ownerName = COALESCE(?, ownerName), ownerPhone = COALESCE(?, ownerPhone), status = COALESCE(?, status), plan = COALESCE(?, plan), expiresAt = COALESCE(?, expiresAt), featuresJson = COALESCE(?, featuresJson), workflowPreset = COALESCE(?, workflowPreset), updatedAt = ? WHERE id = ?'
      )
        .bind(
          payload.name ?? null,
          payload.ownerName ?? null,
          payload.ownerPhone ?? null,
          payload.status ?? null,
          payload.plan ?? null,
          payload.expiresAt !== undefined ? String(payload.expiresAt) : null,
          featuresStr,
          wfPreset,
          nowIso(),
          id
        )
        .run();
      if (payload.name) await setSetting(env, storeKey(id, 'storeName'), String(payload.name));
      // Nếu Super Admin đổi quy trình của quán -> đồng bộ lại các bước cho tất cả quy trình của quán đó
      if (wfPreset) {
        const steps = getPresetSteps(wfPreset);
        const validStepIds = steps.map((s) => s.id);
        const firstStepId = validStepIds[0] || 'receive';
        const { results: wfs } = await env.DB.prepare('SELECT id FROM Workflows WHERE storeId = ?').bind(id).all<{ id: string }>();
        const stmts: D1PreparedStatement[] = [];
        for (const w of wfs) {
          stmts.push(env.DB.prepare('DELETE FROM WorkflowStepChecklists WHERE workflowStepId IN (SELECT id FROM WorkflowSteps WHERE workflowId = ?)').bind(w.id));
          stmts.push(env.DB.prepare('DELETE FROM WorkflowSteps WHERE workflowId = ?').bind(w.id));
          for (const s of steps) {
            stmts.push(env.DB.prepare('INSERT INTO WorkflowSteps (id, workflowId, stepId, name, stepOrder, enabled, slaMinutes) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(makeId('wfs'), w.id, s.id, s.name, s.order, s.sla));
          }
        }
        // Đồng bộ các đơn đang xử lý bị lệch bước cũ sang bước đầu tiên của quy trình mới
        const placeholders = validStepIds.map(() => '?').join(',');
        stmts.push(
          env.DB.prepare(
            `UPDATE Orders SET currentStepId = ?, updatedAt = ? WHERE storeId = ? AND status = 'processing' AND currentStepId NOT IN (${placeholders})`
          ).bind(firstStepId, nowIso(), id, ...validStepIds)
        );
        // Xóa các quyền bước cũ không còn thuộc quy trình mới (VD: bỏ 'payment' khi chuyển sang Quán nhỏ)
        stmts.push(
          env.DB.prepare(
            `DELETE FROM UserStepPermissions WHERE userId IN (SELECT id FROM Users WHERE storeId = ? AND isSuperAdmin = 0) AND stepId NOT IN (${placeholders})`
          ).bind(id, ...validStepIds)
        );
        if (stmts.length) await env.DB.batch(stmts);
        await bumpOrdersVersion(env, 'workflow', 'Super Admin cập nhật quy trình quán', id);
      }
      if (payload.status && String(payload.status) !== 'active') {
        await env.DB.prepare('DELETE FROM Sessions WHERE userId IN (SELECT id FROM Users WHERE storeId = ? AND isSuperAdmin = 0)').bind(id).run();
      }
      return { ok: true };
    }

    case 'deleteStore': {
      if (requireSuper()) return requireSuper()!;
      const id = String(payload.id || '');
      if (!id || id === DEFAULT_STORE_ID) return { ok: false, error: 'Không thể xóa quán mặc định của hệ thống.' };
      await env.DB.batch([
        env.DB.prepare('DELETE FROM Sessions WHERE userId IN (SELECT id FROM Users WHERE storeId = ? AND isSuperAdmin = 0)').bind(id),
        env.DB.prepare('DELETE FROM UserStepPermissions WHERE userId IN (SELECT id FROM Users WHERE storeId = ? AND isSuperAdmin = 0)').bind(id),
        env.DB.prepare('DELETE FROM Users WHERE storeId = ? AND isSuperAdmin = 0').bind(id),
        env.DB.prepare('DELETE FROM PushSubscriptions WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Tables WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuItems WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuCategories WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Workflows WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Orders WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Documents WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Announcements WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM AuditLogs WHERE storeId = ?').bind(id),
        env.DB.prepare('DELETE FROM Settings WHERE key LIKE ?').bind(`s_${id}::%`),
        env.DB.prepare('DELETE FROM Stores WHERE id = ?').bind(id),
      ]);
      return { ok: true };
    }

    case 'getSystemUsage': {
      if (requireGeneral()) return requireGeneral()!;
      const today = todayVnStr();
      // Đẩy phần đếm đang giữ trong RAM xuống D1 trước khi đọc
      await flushRequestCounter(env, today);
      const usageKey = `usage_req_${today}`;
      const [
        reqRow,
        pageCntRow,
        pageSizeRow,
        mediaRow,
        ordTotalRow,
        ordTodayRow,
        menuRow,
        tableRow,
        userRow,
        pushRow,
      ] = await Promise.all([
        env.DB.prepare('SELECT value FROM Settings WHERE key = ?').bind(usageKey).first<{ value: string }>().catch(() => null),
        env.DB.prepare('PRAGMA page_count').first<{ page_count: number }>().catch(() => null),
        env.DB.prepare('PRAGMA page_size').first<{ page_size: number }>().catch(() => null),
        env.DB.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(length(dataBase64)), 0) AS b64len FROM MediaFiles').first<{ cnt: number; b64len: number }>().catch(() => ({ cnt: 0, b64len: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM Orders').first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM Orders WHERE substr(createdAt, 1, 10) = ?').bind(today).first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM MenuItems').first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM Tables').first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM Users').first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM PushSubscriptions').first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
      ]);

      const mediaCount = Number(mediaRow?.cnt || 0);
      const mediaBytes = Math.round(Number(mediaRow?.b64len || 0) * 0.75);
      const ordersTotal = Number(ordTotalRow?.cnt || 0);
      const ordersToday = Number(ordTodayRow?.cnt || 0);
      const menuCount = Number(menuRow?.cnt || 0);
      const tableCount = Number(tableRow?.cnt || 0);
      const userCount = Number(userRow?.cnt || 0);
      const pushDeviceCount = Number(pushRow?.cnt || 0);

      const pageCount = Number(pageCntRow?.page_count || 0);
      const pageSize = Number(pageSizeRow?.page_size || 4096);
      // Một số môi trường Cloudflare D1 chặn PRAGMA -> tự ước tính sát thực tế từ số dòng + dung lượng ảnh
      const d1UsedBytes =
        pageCount > 0
          ? pageCount * pageSize
          : 32768 + mediaBytes + ordersTotal * 1200 + menuCount * 900 + tableCount * 250 + userCount * 400 + pushDeviceCount * 500;

      return {
        ok: true,
        usage: {
          today,
          requestsToday: Number(reqRow?.value || 0),
          requestsLimit: 100000,
          d1UsedBytes,
          d1LimitBytes: 5 * 1024 * 1024 * 1024,
          d1ReadsLimit: 5000000,
          d1WritesLimit: 100000,
          mediaCount,
          mediaBytes,
          ordersTotal,
          ordersToday,
          menuCount,
          tableCount,
          userCount,
          pushDeviceCount,
          checkedAt: nowIso(),
        },
      };
    }

    default:
      return { ok: false, error: `Hành động chưa được hỗ trợ trên Cloudflare Worker: ${action}` };
  }
}

/* ============================================================
 * LIGHTWEIGHT REQUEST COUNTER (RAM BUFFER → FLUSH MỖI 25 REQUEST)
 * ============================================================ */
let memReqDay = '';
let memReqPending = 0;

async function flushRequestCounter(env: Env, day: string): Promise<void> {
  if (memReqPending <= 0) return;
  const delta = memReqPending;
  const targetDay = memReqDay || day;
  memReqPending = 0;
  memReqDay = day;
  const key = `usage_req_${targetDay}`;
  try {
    const existing = await env.DB.prepare('SELECT value FROM Settings WHERE key = ?').bind(key).first<{ value: string }>();
    const nextVal = Number(existing?.value || 0) + delta;
    await env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    )
      .bind(key, String(nextVal), nowIso())
      .run();
  } catch {
    // ignore counter errors
  }
}

function trackRequest(env: Env, ctx: ExecutionContext): void {
  const today = todayVnStr();
  if (memReqDay && memReqDay !== today) {
    const prevDay = memReqDay;
    ctx.waitUntil(flushRequestCounter(env, prevDay));
  }
  memReqDay = today;
  memReqPending += 1;
  if (memReqPending >= 25) {
    ctx.waitUntil(flushRequestCounter(env, today));
  }
}

/* ============================================================
 * WORKER ENTRYPOINT (FETCH + CRON)
 * ============================================================ */

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

    trackRequest(env, ctx);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') {
      return json({ ok: true, service: 'OrderQR Cloudflare Worker + D1 + Web Push', time: nowIso() });
    }

    // Phục vụ ảnh món ăn lưu trong D1 kèm cache CDN Cloudflare vĩnh viễn
    if (request.method === 'GET' && url.pathname.startsWith('/media/')) {
      const mediaId = url.pathname.slice(7).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!mediaId) return new Response('Not found', { status: 404 });
      try {
        const row = await env.DB.prepare('SELECT mimeType, dataBase64 FROM MediaFiles WHERE id = ?')
          .bind(mediaId)
          .first<{ mimeType: string; dataBase64: string }>();
        if (!row) return new Response('Not found', { status: 404 });
        const bytes = Uint8Array.from(atob(row.dataBase64), (c) => c.charCodeAt(0));
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': row.mimeType || 'image/jpeg',
            'Cache-Control': 'public, max-age=31536000, immutable',
            ...CORS_HEADERS,
          },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    }

    if (request.method === 'POST') {
      try {
        const body = (await request.json()) as JsonObj;
        const res = await handleApi(env, ctx, String(body.action || ''), (body.payload as JsonObj) || {}, String(body.token || ''), url.origin);
        return json(res);
      } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
      }
    }

    return json({ ok: false, error: 'Not found' }, 404);
  },

  async scheduled(event: ScheduledEvent, env: Env): Promise<void> {
    await ensureMultiTenantSchema(env);
    if (event.cron === '*/15 * * * *') {
      // Tự động tan ca cho nhân viên đã rời khỏi quán quá 15 phút (phòng trường hợp họ đóng app sau khi rời quán)
      const { results } = await env.DB.prepare(
        "SELECT * FROM Users WHERE isOnShift = 1 AND outOfRangeSince IS NOT NULL AND outOfRangeSince != ''"
      )
        .all<JsonObj>()
        .catch(() => ({ results: [] as JsonObj[] }));
      for (const u of results) {
        const outSinceStr = String(u.outOfRangeSince || '').trim();
        const outMs = new Date(outSinceStr).getTime();
        if (Number.isFinite(outMs) && (Date.now() - outMs) / 60000 >= 15) {
          await performAutoCheckOut(
            env,
            u,
            'Tự động kết thúc ca (rời khỏi quán >15 phút)',
            outSinceStr
          ).catch(() => null);
        }
      }
    }
    if (event.cron === '0 15 * * *') {
      // Báo cáo chốt ca 22:00 giờ VN (15:00 UTC) qua Web Push
      const today = todayVnStr();
      const stats = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS rev FROM Orders WHERE substr(createdAt, 1, 10) = ? AND status != 'cancelled'"
      )
        .bind(today)
        .first<{ cnt: number; rev: number }>();
      await broadcastWebPush(env, 'report', {
        title: `📊 Báo cáo chốt ca ${today}`,
        body: `Tổng đơn: ${stats?.cnt || 0} • Doanh thu: ${formatVnd(stats?.rev || 0)}`,
        tag: `report-${today}`,
        url: `${env.PUBLIC_APP_URL ? env.PUBLIC_APP_URL.replace(/\/$/, '') : ''}/?tab=dashboard`,
      });
    }
  },
};
