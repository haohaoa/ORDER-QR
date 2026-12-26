/**
 * OrderQR — Cloudflare Workers + D1 (SQLite) Backend
 * - Nhanh gấp 10–20 lần Google Apps Script (0.05–0.2s)
 * - Telegram Webhook trực tiếp (KHÔNG lỗi 302 Found, phản hồi tức thì)
 * - Khóa giá & số lượng phía server, chống hủy nhầm bàn còn đơn khác, chống spam 60s
 * - Hỗ trợ lưu ảnh qua URL / ImgBB (không cần thẻ) HOẶC Cloudflare R2 (tùy chọn)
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
  TELEGRAM_BOT_TOKEN?: string;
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

function escHtml(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatVnd(n: unknown): string {
  return String(Math.round(Number(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}

function formatVnTime(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const vn = new Date(d.getTime() + 7 * 3600000);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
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

async function delSetting(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM Settings WHERE key = ?').bind(key).run();
}

async function getStoreConfig(env: Env): Promise<JsonObj> {
  const { results } = await env.DB.prepare('SELECT key, value FROM Settings').all<{ key: string; value: string }>();
  const cfg: JsonObj = {
    storeName: 'OrderQR Bistro',
    tagline: 'Gọi món nhanh bằng mã QR',
    currency: 'VND',
    dailyReportHour: 22,
    slaCheckMinutes: 15,
    telegramBotUsername: '',
    skipEmptyReports: true,
    bankCode: '',
    bankAccountNo: '',
    bankAccountName: '',
    holidays: [] as string[],
  };
  for (const r of results) {
    if (r.key === 'dailyReportHour' || r.key === 'slaCheckMinutes') cfg[r.key] = Number(r.value || 0);
    else if (r.key === 'skipEmptyReports') cfg[r.key] = toBool(r.value);
    else if (!r.key.startsWith('tg_') && r.key !== 'TELEGRAM_BOT_TOKEN' && r.key !== 'ordersVersion') {
      cfg[r.key] = r.value;
    }
  }
  const hols = await env.DB.prepare('SELECT holidayDate FROM Holidays').all<{ holidayDate: string }>();
  cfg.holidays = hols.results.map((h) => String(h.holidayDate));
  return cfg;
}

async function getBotToken(env: Env): Promise<string> {
  if (env.TELEGRAM_BOT_TOKEN) return env.TELEGRAM_BOT_TOKEN;
  return getSetting(env, 'TELEGRAM_BOT_TOKEN');
}

async function bumpOrdersVersion(env: Env, eventType: string, message: string): Promise<void> {
  const ver = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind('ordersVersion', ver, nowIso()),
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind('ordersLastType', eventType, nowIso()),
    env.DB.prepare(
      'INSERT INTO Settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt'
    ).bind('ordersLastMsg', message, nowIso()),
  ]);
}

async function logAudit(
  env: Env,
  actor: { email?: string; fullName?: string } | null,
  eventType: string,
  targetType: string,
  targetId: string,
  summary: string,
  detailNote = ''
): Promise<void> {
  try {
    await env.DB.prepare(
      'INSERT INTO AuditLogs (id, timestamp, actorEmail, actorName, eventType, targetType, targetId, summary, detailNote) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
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
        detailNote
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
      'INSERT OR IGNORE INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)'
    ).bind(id, 'admin', 'Chủ quán (Admin)', 'Quản trị hệ thống', hash, 'active', 'manager', now, now),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'receive'),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'kitchen'),
    env.DB.prepare('INSERT OR IGNORE INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, 'payment'),
  ]);
}

/* ============================================================
 * HYDRATION HELPERS (USERS / MENU / WORKFLOWS / ORDERS)
 * ============================================================ */

interface HydratedUser {
  id: string;
  email: string;
  fullName: string;
  department: string;
  status: string;
  rolePreset: string;
  permissions: { steps: string[]; manageGeneral: boolean; adminAccounts: boolean };
  createdAt: string;
  updatedAt: string;
}

async function hydrateUser(env: Env, u: JsonObj): Promise<HydratedUser> {
  const { results } = await env.DB.prepare('SELECT stepId FROM UserStepPermissions WHERE userId = ?')
    .bind(String(u.id))
    .all<{ stepId: string }>();
  return {
    id: String(u.id),
    email: String(u.email),
    fullName: String(u.fullName),
    department: String(u.department || ''),
    status: String(u.status || 'active'),
    rolePreset: String(u.rolePreset || 'kitchen'),
    permissions: {
      steps: results.map((r) => String(r.stepId)),
      manageGeneral: toBool(u.permManageGeneral),
      adminAccounts: toBool(u.permAdminAccounts),
    },
    createdAt: String(u.createdAt || ''),
    updatedAt: String(u.updatedAt || ''),
  };
}

async function getAllUsersHydrated(env: Env): Promise<HydratedUser[]> {
  const [usersRes, stepsRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM Users ORDER BY createdAt ASC').all<JsonObj>(),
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
  if (!s || new Date(s.expiresAt).getTime() < Date.now()) return null;
  const u = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(s.userId).first<JsonObj>();
  if (!u) return null;
  return hydrateUser(env, u);
}

async function getAllMenuHydrated(env: Env): Promise<JsonObj[]> {
  const [itemsRes, imgsRes, grpRes, chRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM MenuItems ORDER BY category, name').all<JsonObj>(),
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

async function getAllWorkflowsHydrated(env: Env): Promise<JsonObj[]> {
  const [wfRes, stRes, chRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM Workflows ORDER BY isDefault DESC, name ASC').all<JsonObj>(),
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

async function getActiveOrdersHydrated(env: Env): Promise<JsonObj[]> {
  const today = todayVnStr();
  const { results } = await env.DB.prepare(
    "SELECT * FROM Orders WHERE status = 'processing' OR (status != 'cancelled' AND paymentStatus != 'paid') OR substr(createdAt, 1, 10) >= ? ORDER BY createdAt DESC LIMIT 500"
  )
    .bind(today)
    .all<JsonObj>();
  return hydrateOrdersList(env, results);
}

async function getAllOrdersHydrated(env: Env): Promise<JsonObj[]> {
  const { results } = await env.DB.prepare('SELECT * FROM Orders ORDER BY createdAt DESC LIMIT 2000').all<JsonObj>();
  return hydrateOrdersList(env, results);
}

async function getOrderHydratedById(env: Env, id: string): Promise<JsonObj | null> {
  const o = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(id).first<JsonObj>();
  if (!o) return null;
  const list = await hydrateOrdersList(env, [o]);
  return list[0] || null;
}

async function getAllSubscribersHydrated(env: Env): Promise<JsonObj[]> {
  const [subsRes, linksRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM TelegramSubscribers ORDER BY createdAt DESC').all<JsonObj>(),
    env.DB.prepare("SELECT key, value FROM Settings WHERE key LIKE 'tg_link_%'").all<{ key: string; value: string }>(),
  ]);
  const linkMap = new Map<string, string>();
  for (const r of linksRes.results) linkMap.set(r.key.slice(8), String(r.value));
  return subsRes.results.map((s) => {
    const cid = String(s.chatId);
    return {
      chatId: cid,
      username: String(s.username || ''),
      firstName: String(s.firstName || ''),
      lastName: String(s.lastName || ''),
      status: String(s.status || 'pending'),
      notifyNewOrder: toBool(s.notifyNewOrder),
      notifyStep: toBool(s.notifyStep),
      notifyIssue: toBool(s.notifyIssue),
      notifyReport: toBool(s.notifyReport),
      linkedUserId: linkMap.get(cid) || '',
      createdAt: String(s.createdAt || ''),
      updatedAt: String(s.updatedAt || ''),
    };
  });
}

/* ============================================================
 * TELEGRAM BOT HELPERS (NATIVE WEBHOOK — 0.5s!)
 * ============================================================ */

async function tgCall(token: string, method: string, body?: unknown): Promise<JsonObj> {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return (await resp.json().catch(() => ({ ok: false }))) as JsonObj;
}

function buildOrderTgText(order: JsonObj, badge: string, footer: string): string {
  const items = (order.items as JsonObj[]) || [];
  const totalQty = items.reduce((s, it) => s + Number(it.quantity || 1), 0);
  const lines: string[] = [
    `${badge}  •  <b>${escHtml(String(order.tableName || 'Mang đi').toUpperCase())}</b>`,
    '━━━━━━━━━━━━━━━━━━',
    `<code>#${escHtml(order.orderCode)}</code>  •  ${formatVnTime(String(order.createdAt || ''))}`,
  ];
  if (order.guestName && order.guestName !== 'Khách QR') {
    lines.push(`👤 Khách: <b>${escHtml(order.guestName)}</b>`);
  }
  lines.push('', `📋 <b>DANH SÁCH MÓN (${totalQty} món)</b>`);
  items.forEach((it, idx) => {
    const qty = Number(it.quantity || 1);
    const lp = Number(it.unitPrice || 0) * qty;
    lines.push(`▸ <b>${qty}× ${escHtml(it.name)}</b>  —  ${formatVnd(lp)}`);
    const opts = (it.selectedOptions as string[]) || [];
    if (opts.length) lines.push(`   └ ${escHtml(opts.join(' • '))}`);
    if (it.note) lines.push(`   └ <i>Ghi chú: ${escHtml(it.note)}</i>`);
    if (idx < items.length - 1) lines.push('');
  });
  if (order.note) lines.push('', `📝 <b>Ghi chú đơn:</b> <i>${escHtml(order.note)}</i>`);
  lines.push('━━━━━━━━━━━━━━━━━━', `💰 <b>TỔNG CỘNG: ${formatVnd(order.total)}</b>`);
  if (footer) lines.push(footer);
  return lines.join('\n');
}

async function sendOrderTgActionCard(env: Env, order: JsonObj, eventType: 'new_order' | 'step'): Promise<void> {
  const token = await getBotToken(env);
  if (!token) return;
  const stepId = String(order.currentStepId || 'receive');
  const [subs, users, wfs] = await Promise.all([
    getAllSubscribersHydrated(env),
    getAllUsersHydrated(env),
    getAllWorkflowsHydrated(env),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const wf = wfs.find((w) => w.id === order.workflowId) || wfs.find((w) => w.active);
  const steps = ((wf?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled)).sort((a, b) => Number(a.order) - Number(b.order));
  const stepName = String(steps.find((s) => s.id === stepId)?.name || stepId);

  const badge = eventType === 'new_order' ? '🆕 <b>ĐƠN MỚI</b>' : '🔔 <b>CHUYỂN BƯỚC</b>';
  const text = buildOrderTgText(order, badge, `⏳ <b>Đang chờ:</b> ${escHtml(stepName)}`);
  const advLabel = stepId === 'receive' ? '✅ Duyệt & Chuyển Bếp' : stepId === 'kitchen' ? '🍽️ Xong món' : '✔️ Hoàn tất đơn';

  const targets = subs.filter((s) => {
    if (s.status !== 'approved') return false;
    if (eventType === 'new_order' && !s.notifyNewOrder) return false;
    if (eventType === 'step' && !s.notifyStep) return false;
    if (s.linkedUserId) {
      const u = userById.get(String(s.linkedUserId));
      if (!u || u.status !== 'active') return false;
      return u.permissions.manageGeneral || u.permissions.steps.includes(stepId);
    }
    return true;
  });

  await Promise.all(
    targets.map(async (s) => {
      const canAct = Boolean(s.linkedUserId);
      const body: JsonObj = { chat_id: String(s.chatId), text, parse_mode: 'HTML' };
      if (canAct) {
        const row1: JsonObj[] = [{ text: advLabel, callback_data: `ord_adv:${order.id}` }];
        if (stepId !== 'payment') row1.push({ text: '❌ Hủy đơn', callback_data: `ord_can:${order.id}` });
        body.reply_markup = { inline_keyboard: [row1] };
      }
      const res: JsonObj = await tgCall(token, 'sendMessage', body).catch(() => ({ ok: false }));
      const result = res.result as { message_id?: number } | undefined;
      if (res.ok && result?.message_id) {
        await env.DB.prepare(
          'INSERT INTO TelegramOrderMessages (id, orderId, chatId, messageId, canAct, stepId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(makeId('tom'), String(order.id), String(s.chatId), result.message_id, canAct ? 1 : 0, stepId, nowIso())
          .run();
      }
    })
  );
}

async function syncOrderTgMessages(env: Env, order: JsonObj, badge: string, footer: string, keepButtons: boolean): Promise<void> {
  const token = await getBotToken(env);
  if (!token) return;
  const { results } = await env.DB.prepare('SELECT chatId, messageId, canAct, stepId FROM TelegramOrderMessages WHERE orderId = ?')
    .bind(String(order.id))
    .all<{ chatId: string; messageId: number; canAct: number; stepId: string }>();
  if (!results.length) return;
  const text = buildOrderTgText(order, badge, footer);
  await Promise.all(
    results.map(async (m) => {
      const body: JsonObj = { chat_id: m.chatId, message_id: m.messageId, text, parse_mode: 'HTML' };
      if (keepButtons && toBool(m.canAct) && String(order.status) === 'processing') {
        const st = String(order.currentStepId || m.stepId || 'receive');
        const advLabel = st === 'receive' ? '✅ Duyệt & Chuyển Bếp' : st === 'kitchen' ? '🍽️ Xong món' : '✔️ Hoàn tất đơn';
        const row1: JsonObj[] = [{ text: advLabel, callback_data: `ord_adv:${order.id}` }];
        if (st !== 'payment') row1.push({ text: '❌ Hủy đơn', callback_data: `ord_can:${order.id}` });
        body.reply_markup = { inline_keyboard: [row1] };
      }
      await tgCall(token, 'editMessageText', body).catch(() => null);
    })
  );
  if (!keepButtons) {
    await env.DB.prepare('DELETE FROM TelegramOrderMessages WHERE orderId = ?').bind(String(order.id)).run();
  }
}

async function getOrCreateTgLoginToken(env: Env, userId: string, rotate = false): Promise<string> {
  const key = `tg_login_token_${userId}`;
  if (!rotate) {
    const existing = await getSetting(env, key);
    if (existing) return existing;
  } else {
    const prev = await getSetting(env, key);
    if (prev) await delSetting(env, `tg_login_map_${prev}`);
  }
  const tok = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  await setSetting(env, key, tok);
  await setSetting(env, `tg_login_map_${tok}`, userId);
  return tok;
}

async function sendTgLoginMessage(env: Env, token: string, chatId: string, fullName: string, roleText: string, loginUrl: string): Promise<JsonObj> {
  await tgCall(token, 'setChatMenuButton', {
    chat_id: Number(chatId) || chatId,
    menu_button: { type: 'web_app', text: '🚀 Mở hệ thống', web_app: { url: loginUrl } },
  }).catch(() => null);
  const text =
    `🔐 <b>TRUY CẬP HỆ THỐNG ORDERQR</b>\n━━━━━━━━━━━━━━━━━━\n` +
    `👤 Tài khoản: <b>${escHtml(fullName)}</b>\n🏷 Quyền: <b>${escHtml(roleText)}</b>\n\n` +
    `👉 Bấm nút bên dưới (hoặc nút <b>🚀 Mở hệ thống</b> cố định ở góc trái khung chat) để vào thẳng đúng tài khoản.`;
  return tgCall(token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '🚀 Mở hệ thống làm việc', url: loginUrl }]] },
  });
}

async function processTelegramUpdate(env: Env, ctx: ExecutionContext, u: JsonObj): Promise<void> {
  const token = await getBotToken(env);
  if (!token) return;

  if (u.callback_query) {
    const cq = u.callback_query as JsonObj;
    const cqId = String(cq.id);
    const dataStr = String(cq.data || '');
    const msg = cq.message as JsonObj | undefined;
    const chatId = String((msg?.chat as JsonObj | undefined)?.id || (cq.from as JsonObj | undefined)?.id || '');
    const sep = dataStr.indexOf(':');
    if (sep === -1) return void (await tgCall(token, 'answerCallbackQuery', { callback_query_id: cqId, text: 'Không hợp lệ', show_alert: true }));
    const act = dataStr.slice(0, sep);
    const orderId = dataStr.slice(sep + 1);
    const uid = await getSetting(env, `tg_link_${chatId}`);
    if (!uid) return void (await tgCall(token, 'answerCallbackQuery', { callback_query_id: cqId, text: '⛔ Chưa được cấp quyền nhân viên.', show_alert: true }));
    const uRow = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(uid).first<JsonObj>();
    if (!uRow) return void (await tgCall(token, 'answerCallbackQuery', { callback_query_id: cqId, text: '⛔ Tài khoản không tồn tại.', show_alert: true }));
    const user = await hydrateUser(env, uRow);
    if (user.status !== 'active') return void (await tgCall(token, 'answerCallbackQuery', { callback_query_id: cqId, text: '⛔ Tài khoản đang bị khóa.', show_alert: true }));

    if (act === 'ord_adv') {
      const r = await handleAdvanceOrder(env, ctx, { orderId }, user);
      await tgCall(token, 'answerCallbackQuery', {
        callback_query_id: cqId,
        text: r.ok ? '✅ Đã cập nhật đơn!' : String(r.error || 'Lỗi'),
        show_alert: !r.ok,
      });
    } else if (act === 'ord_can') {
      const r = await handleCancelOrder(env, ctx, { orderId, reason: `Hủy qua Telegram bởi ${user.fullName}` }, user);
      await tgCall(token, 'answerCallbackQuery', {
        callback_query_id: cqId,
        text: r.ok ? '❌ Đã hủy đơn.' : String(r.error || 'Lỗi'),
        show_alert: !r.ok,
      });
    }
    return;
  }

  const msg = (u.message || u.edited_message) as JsonObj | undefined;
  const chat = msg?.chat as JsonObj | undefined;
  if (!msg || !chat) return;
  const text = String(msg.text || '').trim();
  if (!text.startsWith('/start')) return;

  const chatId = String(chat.id);
  const firstName = String(chat.first_name || '').trim();
  const lastName = String(chat.last_name || '').trim();
  const username = String(chat.username || '').trim();
  const startArg = text.split(/\s+/)[1] || '';

  const exists = await env.DB.prepare('SELECT chatId FROM TelegramSubscribers WHERE chatId = ?').bind(chatId).first();
  if (!exists) {
    const now = nowIso();
    await env.DB.prepare(
      'INSERT INTO TelegramSubscribers (chatId, username, firstName, lastName, status, notifyNewOrder, notifyStep, notifyIssue, notifyReport, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, 1, 1, 1, 1, ?, ?)'
    )
      .bind(chatId, username, firstName, lastName, 'pending', now, now)
      .run();
  }

  if (startArg.startsWith('bind_')) {
    const bindCode = startArg.replace(/[^a-zA-Z0-9_-]/g, '');
    await setSetting(env, `tg_bind_${bindCode}`, JSON.stringify({ chatId, username, firstName, lastName, at: nowIso() }));
    await tgCall(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ Đã gửi thông tin Telegram của bạn tới Chủ quán!\nVui lòng chờ Chủ quán xác nhận tạo tài khoản & gửi link đăng nhập.',
    });
    return;
  }

  if (!exists) {
    await tgCall(token, 'sendMessage', {
      chat_id: chatId,
      text: '✅ Đã ghi nhận đăng ký nhận thông báo OrderQR!\nVui lòng chờ Admin duyệt trên trang quản trị.',
    });
  }
}

/* ============================================================
 * CORE BUSINESS ACTIONS
 * ============================================================ */

async function handleCreateOrder(env: Env, ctx: ExecutionContext, payload: JsonObj, user: HydratedUser | null, isGuest: boolean): Promise<JsonObj> {
  const items = (payload.items as JsonObj[]) || [];
  if (!items.length) return { ok: false, error: 'Đơn hàng chưa có món nào.' };

  const [wfs, menu] = await Promise.all([getAllWorkflowsHydrated(env), getAllMenuHydrated(env)]);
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
      'INSERT INTO Orders (id, orderCode, tableId, tableName, orderType, guestName, note, subtotal, discount, total, status, paymentStatus, paymentMethod, currentStepId, workflowId, createdBy, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(orderId, code, tableId, tableName, orderType, guestName, String(payload.note || ''), subtotal, discount, total, 'processing', 'unpaid', '', firstStepId, String(wf?.id || ''), isGuest ? 'guest_qr' : user?.email || 'system', now, now),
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
  await bumpOrdersVersion(env, 'new_order', `Đơn mới ${code} (${tableName})`);
  await logAudit(env, { email: isGuest ? 'guest_qr' : user?.email, fullName: actorName }, 'ORDER_CREATE', 'order', orderId, `Tạo đơn ${code}`, `total=${total}`);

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
  ctx.waitUntil(sendOrderTgActionCard(env, hydrated, 'new_order').catch(() => null));
  return { ok: true, order: hydrated };
}

async function handleAdvanceOrder(env: Env, ctx: ExecutionContext, payload: JsonObj, user: HydratedUser): Promise<JsonObj> {
  const order = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(String(payload.orderId || '')).first<JsonObj>();
  if (!order) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
  if (String(order.status) !== 'processing') return { ok: false, error: 'Đơn đã được xử lý trước đó.' };
  if (!user.permissions.manageGeneral && !user.permissions.steps.includes(String(order.currentStepId))) {
    return { ok: false, error: 'Bạn không có quyền thực hiện bước này.' };
  }

  const wfs = await getAllWorkflowsHydrated(env);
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
  await bumpOrdersVersion(env, 'update', `${isLast ? 'Hoàn tất ' : 'Cập nhật '}${String(order.orderCode)}`);
  await logAudit(env, user, 'ORDER_STEP_ADVANCE', 'order', String(order.id), `${order.orderCode} → ${nextStepId}`);

  const hydrated = await getOrderHydratedById(env, String(order.id));
  if (hydrated) {
    const badge = isLast ? '✅ <b>ĐÃ HOÀN TẤT</b>' : '✅ <b>ĐÃ DUYỆT / CHUYỂN BƯỚC</b>';
    const footer = `👤 <b>Thực hiện:</b> ${escHtml(user.fullName)} lúc ${formatVnTime()}`;
    ctx.waitUntil(
      (async () => {
        await syncOrderTgMessages(env, hydrated, badge, footer, false);
        if (!isLast) await sendOrderTgActionCard(env, hydrated, 'step');
      })().catch(() => null)
    );
  }
  return { ok: true, order: hydrated };
}

async function handleCancelOrder(env: Env, ctx: ExecutionContext, payload: JsonObj, user: HydratedUser): Promise<JsonObj> {
  const reason = String(payload.reason || '').trim();
  if (!reason) return { ok: false, error: 'Bắt buộc nhập lý do hủy đơn.' };
  const order = await env.DB.prepare('SELECT * FROM Orders WHERE id = ?').bind(String(payload.orderId || '')).first<JsonObj>();
  if (!order) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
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

  await bumpOrdersVersion(env, 'issue', `Hủy đơn ${String(order.orderCode)} (${reason})`);
  await logAudit(env, user, 'ORDER_CANCEL', 'order', String(order.id), `Hủy đơn ${order.orderCode}: ${reason}`);
  const hydrated = await getOrderHydratedById(env, String(order.id));
  if (hydrated) {
    ctx.waitUntil(
      syncOrderTgMessages(env, hydrated, '❌ <b>ĐÃ HỦY</b>', `❌ <b>Đã hủy bởi:</b> ${escHtml(user.fullName)} lúc ${formatVnTime()}\n📝 Lý do: ${escHtml(reason)}`, false).catch(() => null)
    );
  }
  return { ok: true, order: hydrated };
}

/* ============================================================
 * API ROUTER
 * ============================================================ */

async function handleApi(env: Env, ctx: ExecutionContext, action: string, payload: JsonObj, token: string, workerOrigin = ''): Promise<JsonObj> {
  await ensureDefaultAdmin(env);

  // Public actions
  switch (action) {
    case 'ping':
      return { ok: true, serverTime: nowIso(), schema: 'cloudflare-d1-sql' };

    case 'getPublicData': {
      const [menu, tablesRes, annRes, settings] = await Promise.all([
        getAllMenuHydrated(env),
        env.DB.prepare('SELECT * FROM Tables ORDER BY code ASC').all<JsonObj>(),
        env.DB.prepare('SELECT * FROM Announcements ORDER BY pinned DESC, createdAt DESC').all<JsonObj>(),
        getStoreConfig(env),
      ]);
      return { ok: true, menu, tables: tablesRes.results, announcements: annRes.results.map((a) => ({ ...a, pinned: toBool(a.pinned) })), settings };
    }

    case 'getTableOrders': {
      const code = String(payload.tableCode || '').trim().toLowerCase();
      const workflows = await getAllWorkflowsHydrated(env);
      if (!code) return { ok: true, tableOrders: [], workflows };
      const tbl = await env.DB.prepare('SELECT * FROM Tables WHERE lower(code) = ? OR lower(id) = ? OR lower(name) = ? LIMIT 1')
        .bind(code, code, code)
        .first<JsonObj>();
      if (tbl && String(tbl.status) === 'available') return { ok: true, tableOrders: [], workflows };
      const active = await getActiveOrdersHydrated(env);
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

    case 'createGuestOrder':
      return handleCreateOrder(env, ctx, payload, null, true);

    case 'guestCallStaff': {
      const type = String(payload.type || 'support') === 'bill' ? 'bill' : 'support';
      const tableId = String(payload.tableId || '').trim();
      const tableName = String(payload.tableName || 'Khách QR').trim();
      const key = `call_${(tableId || tableName).replace(/[^a-zA-Z0-9_-]/g, '_')}_${type}`;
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
        await env.DB.prepare("UPDATE Tables SET status = 'waiting_payment', updatedAt = ? WHERE id = ? AND status != 'available'").bind(nowIso(), tableId).run();
      }
      const msgText = type === 'bill' ? 'Yêu cầu tính tiền' : 'Cần nhân viên hỗ trợ tại bàn';
      await bumpOrdersVersion(env, 'issue', `${type === 'bill' ? '💰 ' : '🔔 '}${tableName}: ${msgText}`);
      const tgToken = await getBotToken(env);
      if (tgToken) {
        const subs = (await getAllSubscribersHydrated(env)).filter((s) => s.status === 'approved' && (s.notifyIssue || s.notifyNewOrder));
        const text = `${type === 'bill' ? '💰 <b>YÊU CẦU TÍNH TIỀN</b>' : '🔔 <b>GỌI NHÂN VIÊN</b>'}  •  <b>${escHtml(tableName.toUpperCase())}</b>\n━━━━━━━━━━━━━━━━━━\n📌 Nội dung: <b>${escHtml(msgText)}</b>\n🕒 Lúc: ${formatVnTime()}`;
        ctx.waitUntil(Promise.all(subs.map((s) => tgCall(tgToken, 'sendMessage', { chat_id: String(s.chatId), text, parse_mode: 'HTML' }).catch(() => null))));
      }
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
        await bumpOrdersVersion(env, 'update', `Khách đã hủy đơn ${String(ord.orderCode)}`);
        ctx.waitUntil(syncOrderTgMessages(env, ord, '❌ <b>KHÁCH ĐÃ HỦY ĐƠN</b>', `🚫 Khách hủy món cuối (<b>${escHtml(removed.name)}</b>) lúc ${formatVnTime()}`, false).catch(() => null));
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
      ctx.waitUntil(syncOrderTgMessages(env, { ...ord, items: remaining, subtotal, total }, '🆕 <b>ĐƠN MỚI (ĐÃ CẬP NHẬT)</b>', `✂️ Khách vừa hủy món <b>${escHtml(removed.name)}</b> lúc ${formatVnTime()}`, true).catch(() => null));
      return { ok: true, cancelled: false, orderId, subtotal, total, items: remaining, updatedAt: now };
    }

    case 'authLogin': {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const u = await env.DB.prepare('SELECT * FROM Users WHERE lower(email) = ?').bind(email).first<JsonObj>();
      if (!u || String(u.passwordHash) !== (await hashPassword(env, password))) {
        return { ok: false, error: 'Email hoặc mật khẩu không chính xác.' };
      }
      if (u.status !== 'active') return { ok: false, error: u.status === 'locked' ? 'Tài khoản đã bị khóa.' : 'Tài khoản đang chờ duyệt.' };
      const sessTok = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await env.DB.prepare('INSERT INTO Sessions (token, userId, email, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?)')
        .bind(sessTok, String(u.id), String(u.email), new Date(Date.now() + 7 * 86400000).toISOString(), nowIso())
        .run();
      const user = await hydrateUser(env, u);
      await logAudit(env, user, 'USER_LOGIN', 'user', user.id, 'Đăng nhập hệ thống');
      return { ok: true, token: sessTok, user };
    }

    case 'authLoginByTelegramToken': {
      const tgTok = String(payload.tgLogin || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const userId = await getSetting(env, `tg_login_map_${tgTok}`);
      if (!userId) return { ok: false, error: 'Link đăng nhập đã hết hiệu lực hoặc đã đổi link mới.' };
      const u = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(userId).first<JsonObj>();
      if (!u || u.status !== 'active') return { ok: false, error: 'Tài khoản đã bị khóa hoặc không tồn tại.' };
      const sessTok = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await env.DB.prepare('INSERT INTO Sessions (token, userId, email, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?)')
        .bind(sessTok, String(u.id), String(u.email), new Date(Date.now() + 7 * 86400000).toISOString(), nowIso())
        .run();
      const user = await hydrateUser(env, u);
      const isMgr = user.permissions.manageGeneral || user.permissions.adminAccounts;
      const appUrl = env.PUBLIC_APP_URL || '';
      const initialData = isMgr
        ? {
            tab: 'dashboard',
            appUrl,
            orders: await getAllOrdersHydrated(env),
            workflows: await getAllWorkflowsHydrated(env),
            announcements: (await env.DB.prepare('SELECT * FROM Announcements ORDER BY pinned DESC, createdAt DESC').all<JsonObj>()).results.map((a) => ({ ...a, pinned: toBool(a.pinned) })),
            settings: await getStoreConfig(env),
            syncedAt: nowIso(),
          }
        : {
            tab: 'tables',
            appUrl,
            tables: (await env.DB.prepare('SELECT * FROM Tables ORDER BY code ASC').all<JsonObj>()).results,
            orders: await getActiveOrdersHydrated(env),
            menu: await getAllMenuHydrated(env),
            workflows: await getAllWorkflowsHydrated(env),
            settings: await getStoreConfig(env),
            syncedAt: nowIso(),
          };
      return { ok: true, token: sessTok, user, initialData };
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

  const requireGeneral = () => (user.permissions.manageGeneral ? null : { ok: false, error: 'Cần quyền Quản lý chung.' });
  const requireAdmin = () => (user.permissions.adminAccounts ? null : { ok: false, error: 'Cần quyền Chủ quán / Admin Tài khoản.' });

  switch (action) {
    case 'checkOrdersVersion':
      return {
        ok: true,
        version: (await getSetting(env, 'ordersVersion')) || '1',
        eventType: (await getSetting(env, 'ordersLastType')) || 'init',
        message: (await getSetting(env, 'ordersLastMsg')) || '',
      };

    case 'loadInitialData':
      return {
        ok: true,
        appUrl: env.PUBLIC_APP_URL || '',
        user,
        settings: await getStoreConfig(env),
        workflows: await getAllWorkflowsHydrated(env),
        orders: await getAllOrdersHydrated(env),
        announcements: (await env.DB.prepare('SELECT * FROM Announcements ORDER BY pinned DESC, createdAt DESC').all<JsonObj>()).results.map((a) => ({ ...a, pinned: toBool(a.pinned) })),
        syncedAt: nowIso(),
      };

    case 'loadTabData': {
      const tab = String(payload.tab || 'dashboard');
      const res: JsonObj = { ok: true, tab, appUrl: env.PUBLIC_APP_URL || '', syncedAt: nowIso() };
      if (tab === 'dashboard') {
        res.orders = await getAllOrdersHydrated(env);
        res.workflows = await getAllWorkflowsHydrated(env);
        res.announcements = (await env.DB.prepare('SELECT * FROM Announcements ORDER BY pinned DESC, createdAt DESC').all<JsonObj>()).results.map((a) => ({ ...a, pinned: toBool(a.pinned) }));
      } else if (tab === 'orders') {
        res.orders = await getActiveOrdersHydrated(env);
        res.workflows = await getAllWorkflowsHydrated(env);
        res.menu = await getAllMenuHydrated(env);
      } else if (tab === 'menu') {
        res.categories = (await env.DB.prepare('SELECT * FROM MenuCategories ORDER BY sortOrder ASC').all<JsonObj>()).results;
        res.menu = await getAllMenuHydrated(env);
      } else if (tab === 'tables') {
        res.tables = (await env.DB.prepare('SELECT * FROM Tables ORDER BY code ASC').all<JsonObj>()).results;
        res.orders = await getActiveOrdersHydrated(env);
        res.menu = await getAllMenuHydrated(env);
        res.workflows = await getAllWorkflowsHydrated(env);
        res.settings = await getStoreConfig(env);
      } else if (tab === 'workflows') {
        res.workflows = await getAllWorkflowsHydrated(env);
      } else if (tab === 'documents') {
        res.documents = (await env.DB.prepare('SELECT * FROM Documents ORDER BY createdAt DESC').all<JsonObj>()).results;
      } else if (tab === 'audit') {
        res.auditLogs = (await env.DB.prepare('SELECT * FROM AuditLogs ORDER BY timestamp DESC LIMIT 500').all<JsonObj>()).results;
      } else if (tab === 'accounts') {
        if (requireAdmin()) return requireAdmin()!;
        res.users = await getAllUsersHydrated(env);
        res.workflows = await getAllWorkflowsHydrated(env);
        res.subscribers = await getAllSubscribersHydrated(env);
        res.settings = await getStoreConfig(env);
      } else if (tab === 'telegram') {
        if (requireGeneral()) return requireGeneral()!;
        res.subscribers = await getAllSubscribersHydrated(env);
        res.users = await getAllUsersHydrated(env);
        res.workflows = await getAllWorkflowsHydrated(env);
        res.settings = await getStoreConfig(env);
        res.hasToken = Boolean(await getBotToken(env));
      } else if (tab === 'backup') {
        if (requireGeneral()) return requireGeneral()!;
        res.orders = await getAllOrdersHydrated(env);
        res.settings = await getStoreConfig(env);
      }
      return res;
    }

    case 'createOrder':
      return handleCreateOrder(env, ctx, payload, user, false);
    case 'advanceOrderStep':
      return handleAdvanceOrder(env, ctx, payload, user);
    case 'cancelOrder':
      return handleCancelOrder(env, ctx, payload, user);

    case 'approveAllPendingOrders': {
      const tableId = String(payload.tableId || '');
      const wfs = await getAllWorkflowsHydrated(env);
      const primary = wfs.find((w) => w.isDefault && w.active) || wfs.find((w) => w.active);
      const enabled = ((primary?.steps as JsonObj[]) || []).filter((s) => toBool(s.enabled));
      const targetStep = !enabled.some((s) => s.id === 'receive') && enabled.some((s) => s.id === 'kitchen') ? 'kitchen' : 'receive';
      if (!user.permissions.manageGeneral && !user.permissions.steps.includes(targetStep)) {
        return { ok: false, error: 'Bạn không có quyền duyệt hàng loạt.' };
      }
      const query = tableId
        ? env.DB.prepare("SELECT id FROM Orders WHERE status = 'processing' AND currentStepId = ? AND tableId = ?").bind(targetStep, tableId)
        : env.DB.prepare("SELECT id FROM Orders WHERE status = 'processing' AND currentStepId = ?").bind(targetStep);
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
      await bumpOrdersVersion(env, 'update', `Sửa món đơn ${String(ord.orderCode)}`);
      const hydrated = await getOrderHydratedById(env, orderId);
      if (hydrated) ctx.waitUntil(syncOrderTgMessages(env, hydrated, '✏️ <b>ĐƠN ĐÃ CHỈNH SỬA</b>', `👤 Cập nhật bởi <b>${escHtml(user.fullName)}</b> lúc ${formatVnTime()}`, hydrated.status === 'processing').catch(() => null));
      return { ok: true, order: hydrated };
    }

    case 'updateOrderPayment': {
      const orderId = String(payload.orderId || '');
      await env.DB.prepare('UPDATE Orders SET paymentStatus = ?, paymentMethod = ?, updatedAt = ? WHERE id = ?')
        .bind(String(payload.paymentStatus || 'paid'), String(payload.paymentMethod || 'cash'), nowIso(), orderId)
        .run();
      await bumpOrdersVersion(env, 'update', 'Cập nhật thanh toán');
      return { ok: true, order: await getOrderHydratedById(env, orderId) };
    }

    case 'settleTable': {
      const tableId = String(payload.tableId || '');
      const method = String(payload.paymentMethod || 'cash');
      const now = nowIso();
      await env.DB.batch([
        env.DB.prepare("UPDATE Orders SET status = 'completed', currentStepId = 'completed', paymentStatus = 'paid', paymentMethod = ?, updatedAt = ? WHERE tableId = ? AND status != 'cancelled' AND (status != 'completed' OR paymentStatus != 'paid')").bind(method, now, tableId),
        env.DB.prepare("UPDATE Tables SET status = 'available', activeOrderId = '', updatedAt = ? WHERE id = ?").bind(now, tableId),
      ]);
      await bumpOrdersVersion(env, 'update', 'Thanh toán & đóng bàn thành công');
      await logAudit(env, user, 'TABLE_SETTLE', 'table', tableId, `Thanh toán & đóng bàn (${method})`);
      return { ok: true };
    }

    case 'saveTable': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('tbl'));
      const code = String(payload.code || `B${Math.floor(10 + Math.random() * 89)}`).trim().toUpperCase();
      await env.DB.prepare(
        'INSERT INTO Tables (id, code, name, area, capacity, status, activeOrderId, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, name = excluded.name, area = excluded.area, capacity = excluded.capacity, status = excluded.status, updatedAt = excluded.updatedAt'
      )
        .bind(id, code, String(payload.name || code), String(payload.area || 'Tầng 1'), Number(payload.capacity || 4), String(payload.status || 'available'), String(payload.activeOrderId || ''), now)
        .run();
      return { ok: true, table: { id, code, name: payload.name || code, area: payload.area || 'Tầng 1', capacity: Number(payload.capacity || 4), status: payload.status || 'available', updatedAt: now } };
    }
    case 'deleteTable': {
      if (requireGeneral()) return requireGeneral()!;
      await env.DB.prepare('DELETE FROM Tables WHERE id = ?').bind(String(payload.id || '')).run();
      return { ok: true };
    }

    case 'saveMenuCategory': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('cat'));
      const newName = String(payload.name || '').trim();
      if (!newName) return { ok: false, error: 'Tên loại sản phẩm không được để trống.' };
      const existingCat = await env.DB.prepare('SELECT name FROM MenuCategories WHERE id = ?').bind(id).first<{ name: string }>();
      await env.DB.prepare(
        'INSERT INTO MenuCategories (id, name, sortOrder, description, updatedAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, sortOrder = excluded.sortOrder, description = excluded.description, updatedAt = excluded.updatedAt'
      )
        .bind(id, newName, Number(payload.sortOrder || 1), String(payload.description || ''), now)
        .run();
      // Nếu đổi tên loại -> tự động đồng bộ tên loại cho tất cả món đang thuộc loại đó
      if (existingCat && existingCat.name && existingCat.name !== newName) {
        await env.DB.prepare('UPDATE MenuItems SET category = ?, updatedAt = ? WHERE category = ?')
          .bind(newName, now, existingCat.name)
          .run();
      }
      return { ok: true, categories: (await env.DB.prepare('SELECT * FROM MenuCategories ORDER BY sortOrder ASC').all<JsonObj>()).results };
    }
    case 'deleteMenuCategory': {
      if (requireGeneral()) return requireGeneral()!;
      const id = String(payload.id || '');
      const existingCat = await env.DB.prepare('SELECT name FROM MenuCategories WHERE id = ?').bind(id).first<{ name: string }>();
      if (existingCat?.name) {
        const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM MenuItems WHERE category = ?').bind(existingCat.name).first<{ c: number }>();
        if (cnt && Number(cnt.c) > 0) {
          return { ok: false, error: `Còn ${cnt.c} món thuộc loại "${existingCat.name}". Vui lòng chuyển hoặc xóa món trước.` };
        }
      }
      await env.DB.prepare('DELETE FROM MenuCategories WHERE id = ?').bind(id).run();
      return { ok: true, categories: (await env.DB.prepare('SELECT * FROM MenuCategories ORDER BY sortOrder ASC').all<JsonObj>()).results };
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
          'INSERT INTO MenuItems (id, name, category, price, description, imageUrl, available, featured, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category, price = excluded.price, description = excluded.description, imageUrl = excluded.imageUrl, available = excluded.available, featured = excluded.featured, updatedAt = excluded.updatedAt'
        ).bind(id, name, category, price, String(payload.description || ''), imgs[0], payload.available !== false ? 1 : 0, payload.featured ? 1 : 0, now),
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
      return { ok: true, menu: await getAllMenuHydrated(env) };
    }
    case 'deleteMenuItem': {
      if (requireGeneral()) return requireGeneral()!;
      const id = String(payload.id || '');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM MenuItemImages WHERE menuItemId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionChoices WHERE groupId IN (SELECT id FROM MenuOptionGroups WHERE menuItemId = ?)').bind(id),
        env.DB.prepare('DELETE FROM MenuOptionGroups WHERE menuItemId = ?').bind(id),
        env.DB.prepare('DELETE FROM MenuItems WHERE id = ?').bind(id),
      ]);
      return { ok: true };
    }

    case 'saveWorkflow': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('wf'));
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          'INSERT INTO Workflows (id, name, orderType, active, isDefault, updatedAt) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, orderType = excluded.orderType, active = excluded.active, isDefault = excluded.isDefault, updatedAt = excluded.updatedAt'
        ).bind(id, String(payload.name || ''), String(payload.orderType || 'dine_in'), payload.active !== false ? 1 : 0, payload.isDefault ? 1 : 0, now),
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
      await bumpOrdersVersion(env, 'workflow', `Cập nhật quy trình: ${String(payload.name || '')}`);
      return { ok: true, workflows: await getAllWorkflowsHydrated(env) };
    }

    case 'saveAnnouncement': {
      if (requireGeneral()) return requireGeneral()!;
      const now = nowIso();
      const id = String(payload.id || makeId('ann'));
      await env.DB.prepare(
        'INSERT INTO Announcements (id, title, content, level, pinned, authorName, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content, level = excluded.level, pinned = excluded.pinned, updatedAt = excluded.updatedAt'
      )
        .bind(id, String(payload.title || ''), String(payload.content || ''), String(payload.level || 'info'), payload.pinned ? 1 : 0, user.fullName, now, now)
        .run();
      return { ok: true };
    }
    case 'deleteAnnouncement': {
      if (requireGeneral()) return requireGeneral()!;
      await env.DB.prepare('DELETE FROM Announcements WHERE id = ?').bind(String(payload.id || '')).run();
      return { ok: true };
    }

    case 'saveSettings': {
      if (requireGeneral()) return requireGeneral()!;
      const keys = ['storeName', 'tagline', 'currency', 'dailyReportHour', 'slaCheckMinutes', 'telegramBotUsername', 'skipEmptyReports', 'bankCode', 'bankAccountNo', 'bankAccountName'];
      for (const k of keys) {
        if (payload[k] !== undefined) await setSetting(env, k, String(payload[k]));
      }
      return { ok: true, settings: await getStoreConfig(env) };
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

    // Users & RBAC
    case 'createUser': {
      if (requireAdmin()) return requireAdmin()!;
      const now = nowIso();
      const id = makeId('usr');
      const email = String(payload.email || '').trim().toLowerCase();
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare('INSERT INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, email, String(payload.fullName || ''), String(payload.department || 'Nhân viên'), await hashPassword(env, String(payload.password || 'Staff@123')), String(payload.status || 'active'), String(payload.rolePreset || 'kitchen'), perms.manageGeneral ? 1 : 0, perms.adminAccounts ? 1 : 0, now, now),
      ];
      for (const st of perms.steps || []) stmts.push(env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, st));
      await env.DB.batch(stmts);
      return { ok: true, users: await getAllUsersHydrated(env) };
    }

    case 'updateUserAccess': {
      if (requireAdmin()) return requireAdmin()!;
      const id = String(payload.userId || payload.id || '');
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const newPass = String(payload.password || '').trim();
      const newHash = newPass.length >= 6 ? await hashPassword(env, newPass) : null;
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare('UPDATE Users SET email = COALESCE(?, email), fullName = COALESCE(?, fullName), department = COALESCE(?, department), status = COALESCE(?, status), rolePreset = COALESCE(?, rolePreset), passwordHash = COALESCE(?, passwordHash), permManageGeneral = ?, permAdminAccounts = ?, updatedAt = ? WHERE id = ?')
          .bind(payload.email ? String(payload.email).trim().toLowerCase() : null, payload.fullName || null, payload.department || null, payload.status || null, payload.rolePreset || null, newHash, perms.manageGeneral ? 1 : 0, perms.adminAccounts ? 1 : 0, nowIso(), id),
        env.DB.prepare('DELETE FROM UserStepPermissions WHERE userId = ?').bind(id),
      ];
      for (const st of perms.steps || []) stmts.push(env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), id, st));
      await env.DB.batch(stmts);
      return { ok: true, users: await getAllUsersHydrated(env) };
    }

    case 'deleteUser': {
      if (requireAdmin()) return requireAdmin()!;
      const id = String(payload.userId || payload.id || '');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM UserStepPermissions WHERE userId = ?').bind(id),
        env.DB.prepare('DELETE FROM Sessions WHERE userId = ?').bind(id),
        env.DB.prepare('DELETE FROM Users WHERE id = ?').bind(id),
      ]);
      return { ok: true, users: await getAllUsersHydrated(env) };
    }

    // Telegram Admin & QR Onboarding
    case 'checkTelegramBotStatus': {
      if (requireGeneral()) return requireGeneral()!;
      const tgToken = await getBotToken(env);
      const savedUsername = await getSetting(env, 'telegramBotUsername');
      if (!tgToken) return { ok: true, configured: false, alive: false, savedUsername, checkedAt: nowIso(), error: 'Chưa cấu hình Bot Token.' };
      const me = await tgCall(tgToken, 'getMe');
      if (!me.ok) return { ok: true, configured: true, alive: false, savedUsername, checkedAt: nowIso(), error: String(me.description || 'Token không hợp lệ') };
      const bot = me.result as JsonObj;
      const wh = await tgCall(tgToken, 'getWebhookInfo');
      const whr = (wh.result as JsonObj) || {};
      return {
        ok: true,
        configured: true,
        alive: true,
        savedUsername,
        bot: { id: bot.id, firstName: bot.first_name, username: bot.username },
        webhook: { url: String(whr.url || ''), pendingUpdateCount: Number(whr.pending_update_count || 0), lastErrorMessage: String(whr.last_error_message || '') },
        checkedAt: nowIso(),
      };
    }

    case 'saveTelegramToken': {
      if (requireGeneral()) return requireGeneral()!;
      const rawTok = String(payload.botToken || '').trim() || (await getBotToken(env));
      if (!rawTok) return { ok: false, error: 'Vui lòng nhập Bot Token.' };
      const me = await tgCall(rawTok, 'getMe');
      if (!me.ok) return { ok: false, error: `Token không hợp lệ: ${String(me.description || '')}` };
      const bot = me.result as JsonObj;
      await setSetting(env, 'TELEGRAM_BOT_TOKEN', rawTok);
      await setSetting(env, 'telegramBotUsername', String(bot.username || ''));
      // Trên Cloudflare Worker KHÔNG bị lỗi 302 -> tự động kích hoạt Webhook siêu tốc luôn!
      let webhook = { url: '', pendingUpdateCount: 0, lastErrorMessage: '' };
      if (workerOrigin && workerOrigin.startsWith('https://')) {
        const whUrl = `${workerOrigin}/telegram/webhook`;
        await tgCall(rawTok, 'setWebhook', { url: whUrl, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false }).catch(() => null);
        const wh: JsonObj = await tgCall(rawTok, 'getWebhookInfo').catch(() => ({ ok: false }));
        const whr = (wh.result as JsonObj) || {};
        webhook = { url: String(whr.url || whUrl), pendingUpdateCount: Number(whr.pending_update_count || 0), lastErrorMessage: String(whr.last_error_message || '') };
      }
      return { ok: true, configured: true, alive: true, bot: { id: bot.id, firstName: bot.first_name, username: bot.username }, webhook, checkedAt: nowIso() };
    }

    case 'setTelegramWebhook': {
      if (requireGeneral()) return requireGeneral()!;
      const tgToken = await getBotToken(env);
      const url = String(payload.webhookUrl || '').trim();
      if (!tgToken || !url.startsWith('https://')) return { ok: false, error: 'Thiếu Bot Token hoặc URL Webhook HTTPS.' };
      const res = await tgCall(tgToken, 'setWebhook', { url, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
      if (!res.ok) return { ok: false, error: String(res.description || 'Không bật được Webhook.') };
      const wh = await tgCall(tgToken, 'getWebhookInfo');
      return { ok: true, webhook: { url: String((wh.result as JsonObj)?.url || url), pendingUpdateCount: 0, lastErrorMessage: '' } };
    }

    case 'deleteTelegramWebhook': {
      if (requireGeneral()) return requireGeneral()!;
      const tgToken = await getBotToken(env);
      if (tgToken) await tgCall(tgToken, 'deleteWebhook', { drop_pending_updates: false });
      return { ok: true, webhook: { url: '', pendingUpdateCount: 0, lastErrorMessage: '' } };
    }

    case 'deleteTelegramConfig': {
      if (requireGeneral()) return requireGeneral()!;
      const tgToken = await getBotToken(env);
      if (tgToken) await tgCall(tgToken, 'deleteWebhook', { drop_pending_updates: false });
      await delSetting(env, 'TELEGRAM_BOT_TOKEN');
      await delSetting(env, 'telegramBotUsername');
      return { ok: true, configured: false, alive: false, savedUsername: '', checkedAt: nowIso() };
    }

    case 'updateTelegramBotProfile': {
      if (requireGeneral()) return requireGeneral()!;
      const tgToken = await getBotToken(env);
      if (!tgToken) return { ok: false, error: 'Chưa cấu hình Bot Token.' };
      if (payload.name) await tgCall(tgToken, 'setMyName', { name: String(payload.name).slice(0, 64) });
      if (payload.shortDescription !== undefined) await tgCall(tgToken, 'setMyShortDescription', { short_description: String(payload.shortDescription).slice(0, 120) });
      if (payload.description !== undefined) await tgCall(tgToken, 'setMyDescription', { description: String(payload.description).slice(0, 512) });
      return handleApi(env, ctx, 'checkTelegramBotStatus', {}, token);
    }

    case 'checkTelegramBindStatus': {
      if (requireAdmin()) return requireAdmin()!;
      const bindCode = String(payload.bindCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const raw = await getSetting(env, `tg_bind_${bindCode}`);
      if (raw) return { ok: true, found: true, profile: JSON.parse(raw) };

      // Dự phòng tự chữa: nếu Webhook chưa trỏ vào Cloudflare Worker thì kéo getUpdates bắt ngay người vừa quét QR rồi bật Webhook!
      const tgToken = await getBotToken(env);
      if (tgToken) {
        const wh: JsonObj = await tgCall(tgToken, 'getWebhookInfo').catch(() => ({ ok: false }));
        const curWhUrl = String((wh.result as JsonObj)?.url || '');
        const expectedWhUrl = workerOrigin && workerOrigin.startsWith('https://') ? `${workerOrigin}/telegram/webhook` : '';
        if (!curWhUrl) {
          const upd: JsonObj = await tgCall(tgToken, 'getUpdates', { timeout: 0, allowed_updates: ['message', 'callback_query'] }).catch(() => ({ ok: false }));
          const list = (upd.result as JsonObj[]) || [];
          let lastId = 0;
          for (const u of list) {
            if (Number(u.update_id) > lastId) lastId = Number(u.update_id);
            await processTelegramUpdate(env, ctx, u);
          }
          if (lastId > 0) await tgCall(tgToken, 'getUpdates', { offset: lastId + 1, timeout: 0 }).catch(() => null);
          if (expectedWhUrl) {
            await tgCall(tgToken, 'setWebhook', { url: expectedWhUrl, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false }).catch(() => null);
          }
          const rawAfter = await getSetting(env, `tg_bind_${bindCode}`);
          if (rawAfter) return { ok: true, found: true, profile: JSON.parse(rawAfter) };
        } else if (expectedWhUrl && curWhUrl !== expectedWhUrl) {
          await tgCall(tgToken, 'setWebhook', { url: expectedWhUrl, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false }).catch(() => null);
        }
      }
      return { ok: true, found: false };
    }

    case 'createStaffFromTelegram': {
      if (requireGeneral()) return requireGeneral()!;
      const chatId = String(payload.chatId || '').trim();
      const now = nowIso();
      const userId = makeId('usr');
      const email = String(payload.email || `tg_${chatId}@orderqr.local`).trim().toLowerCase();
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare('INSERT INTO Users (id, email, fullName, department, passwordHash, status, rolePreset, permManageGeneral, permAdminAccounts, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(userId, email, String(payload.fullName || 'Nhân viên'), String(payload.department || 'Nhân viên'), await hashPassword(env, crypto.randomUUID()), 'active', String(payload.rolePreset || 'kitchen'), perms.manageGeneral ? 1 : 0, perms.adminAccounts ? 1 : 0, now, now),
        env.DB.prepare("UPDATE TelegramSubscribers SET status = 'approved', notifyNewOrder = ?, notifyStep = ?, notifyIssue = ?, notifyReport = ?, updatedAt = ? WHERE chatId = ?")
          .bind(payload.notifyNewOrder !== false ? 1 : 0, payload.notifyStep !== false ? 1 : 0, payload.notifyIssue !== false ? 1 : 0, payload.notifyReport ? 1 : 0, now, chatId),
      ];
      for (const st of perms.steps || []) stmts.push(env.DB.prepare('INSERT INTO UserStepPermissions (id, userId, stepId) VALUES (?, ?, ?)').bind(makeId('usp'), userId, st));
      await env.DB.batch(stmts);
      await setSetting(env, `tg_link_${chatId}`, userId);

      const tgLoginTok = await getOrCreateTgLoginToken(env, userId, false);
      const loginUrl = env.PUBLIC_APP_URL ? `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/?tgLogin=${tgLoginTok}` : '';
      let sent = false;
      const tgToken = await getBotToken(env);
      if (tgToken && loginUrl && payload.sendLink !== false) {
        const sr = await sendTgLoginMessage(env, tgToken, chatId, String(payload.fullName || 'Nhân viên'), String(payload.department || 'Nhân viên'), loginUrl);
        sent = Boolean(sr.ok);
      }
      return { ok: true, users: await getAllUsersHydrated(env), subscribers: await getAllSubscribersHydrated(env), loginUrl, sent };
    }

    case 'sendTelegramLoginLink': {
      if (requireGeneral()) return requireGeneral()!;
      const chatId = String(payload.chatId || '').trim();
      const userId = String(payload.userId || (await getSetting(env, `tg_link_${chatId}`)) || '');
      const u = await env.DB.prepare('SELECT * FROM Users WHERE id = ?').bind(userId).first<JsonObj>();
      if (!u || !env.PUBLIC_APP_URL) return { ok: false, error: 'Thiếu tài khoản hoặc PUBLIC_APP_URL.' };
      const tgToken = await getBotToken(env);
      if (!tgToken) return { ok: false, error: 'Chưa cấu hình Bot Token.' };
      const tok = await getOrCreateTgLoginToken(env, userId, Boolean(payload.rotate));
      const loginUrl = `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/?tgLogin=${tok}`;
      const sr = await sendTgLoginMessage(env, tgToken, chatId, String(u.fullName), String(u.department || u.rolePreset), loginUrl);
      return sr.ok ? { ok: true, loginUrl } : { ok: false, error: String(sr.description || 'Gửi thất bại.') };
    }

    case 'updateTelegramSubscriber': {
      if (requireGeneral()) return requireGeneral()!;
      const cid = String(payload.chatId || '');
      await env.DB.prepare('UPDATE TelegramSubscribers SET status = ?, notifyNewOrder = ?, notifyStep = ?, notifyIssue = ?, notifyReport = ?, updatedAt = ? WHERE chatId = ?')
        .bind(String(payload.status || 'approved'), payload.notifyNewOrder ? 1 : 0, payload.notifyStep ? 1 : 0, payload.notifyIssue ? 1 : 0, payload.notifyReport ? 1 : 0, nowIso(), cid)
        .run();
      return { ok: true, subscribers: await getAllSubscribersHydrated(env) };
    }
    case 'deleteTelegramSubscriber': {
      if (requireGeneral()) return requireGeneral()!;
      const cid = String(payload.chatId || '');
      await env.DB.prepare('DELETE FROM TelegramSubscribers WHERE chatId = ?').bind(cid).run();
      await delSetting(env, `tg_link_${cid}`);
      return { ok: true, subscribers: await getAllSubscribersHydrated(env) };
    }
    case 'linkTelegramUser': {
      if (requireGeneral()) return requireGeneral()!;
      const cid = String(payload.chatId || '');
      const uid = String(payload.userId || '');
      if (uid) await setSetting(env, `tg_link_${cid}`, uid);
      else await delSetting(env, `tg_link_${cid}`);
      return { ok: true, subscribers: await getAllSubscribersHydrated(env) };
    }
    case 'syncTelegram':
      return { ok: true, added: 0, subscribers: await getAllSubscribersHydrated(env), note: 'Cloudflare Worker nhận tin trực tiếp qua Webhook (tức thì, không cần đồng bộ tay).' };

    default:
      return { ok: false, error: `Hành động chưa được hỗ trợ trên Cloudflare Worker: ${action}` };
  }
}

/* ============================================================
 * WORKER ENTRYPOINT (FETCH + CRON)
 * ============================================================ */

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') {
      return json({ ok: true, service: 'OrderQR Cloudflare Worker + D1', time: nowIso() });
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
        // Telegram Webhook trực tiếp (trả 200 OK ngay tức thì!)
        if (url.pathname === '/telegram/webhook' || body.update_id !== undefined) {
          ctx.waitUntil(processTelegramUpdate(env, ctx, body).catch(() => null));
          return new Response('OK', { status: 200 });
        }
        const res = await handleApi(env, ctx, String(body.action || ''), (body.payload as JsonObj) || {}, String(body.token || ''), url.origin);
        return json(res);
      } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
      }
    }

    return json({ ok: false, error: 'Not found' }, 404);
  },

  async scheduled(event: ScheduledEvent, env: Env): Promise<void> {
    const token = await getBotToken(env);
    if (!token) return;
    const subs = (await getAllSubscribersHydrated(env)).filter((s) => s.status === 'approved' && (s.notifyReport || s.notifyIssue));
    if (!subs.length) return;

    if (event.cron === '0 15 * * *') {
      // Báo cáo chốt ca 22:00 giờ VN (15:00 UTC)
      const today = todayVnStr();
      const stats = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS rev FROM Orders WHERE substr(createdAt, 1, 10) = ? AND status != 'cancelled'"
      )
        .bind(today)
        .first<{ cnt: number; rev: number }>();
      const text = `📊 <b>BÁO CÁO CHỐT CA ${today}</b>\n━━━━━━━━━━━━━━━━━━\n🧾 Tổng đơn: <b>${stats?.cnt || 0}</b>\n💰 Doanh thu: <b>${formatVnd(stats?.rev || 0)}</b>`;
      await Promise.all(subs.filter((s) => s.notifyReport).map((s) => tgCall(token, 'sendMessage', { chat_id: String(s.chatId), text, parse_mode: 'HTML' }).catch(() => null)));
    }
  },
};
