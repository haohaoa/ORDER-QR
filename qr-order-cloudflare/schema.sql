-- ============================================================
-- OrderQR — Cloudflare D1 (SQLite) Normalized Schema
-- Chuyển 1:1 từ 24 sheet chuẩn SQL của phiên bản Google Sheets
-- ============================================================

-- 1. Tài khoản & Phân quyền (1-N)
CREATE TABLE IF NOT EXISTS Users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  fullName TEXT NOT NULL,
  department TEXT DEFAULT 'Nhân viên',
  passwordHash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  rolePreset TEXT NOT NULL DEFAULT 'kitchen',
  permManageGeneral INTEGER NOT NULL DEFAULT 0,
  permAdminAccounts INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS UserStepPermissions (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  stepId TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usp_userId ON UserStepPermissions(userId);

CREATE TABLE IF NOT EXISTS OtpCodes (
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  purpose TEXT DEFAULT 'register',
  createdAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Sessions (
  token TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  email TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_userId ON Sessions(userId);

-- 2. Bàn / Khu vực
CREATE TABLE IF NOT EXISTS Tables (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  area TEXT DEFAULT 'Tầng 1',
  capacity INTEGER NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'available',
  activeOrderId TEXT DEFAULT '',
  updatedAt TEXT NOT NULL
);

-- 3. Thực đơn, Loại & Nhiều ảnh + Size/Topping (1-N-N)
CREATE TABLE IF NOT EXISTS MenuCategories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sortOrder INTEGER NOT NULL DEFAULT 1,
  description TEXT DEFAULT '',
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS MenuItems (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  imageUrl TEXT DEFAULT '',
  available INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS MenuItemImages (
  id TEXT PRIMARY KEY,
  menuItemId TEXT NOT NULL,
  imageUrl TEXT NOT NULL,
  sortOrder INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_mii_itemId ON MenuItemImages(menuItemId);

CREATE TABLE IF NOT EXISTS MenuOptionGroups (
  id TEXT PRIMARY KEY,
  menuItemId TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'single',
  sortOrder INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_mog_itemId ON MenuOptionGroups(menuItemId);

CREATE TABLE IF NOT EXISTS MenuOptionChoices (
  id TEXT PRIMARY KEY,
  groupId TEXT NOT NULL,
  label TEXT NOT NULL,
  extraPrice REAL NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_moc_groupId ON MenuOptionChoices(groupId);

-- 4. Quy trình động & Checklist
CREATE TABLE IF NOT EXISTS Workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  orderType TEXT NOT NULL DEFAULT 'dine_in',
  active INTEGER NOT NULL DEFAULT 1,
  isDefault INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS WorkflowSteps (
  id TEXT PRIMARY KEY,
  workflowId TEXT NOT NULL,
  stepId TEXT NOT NULL,
  name TEXT NOT NULL,
  stepOrder INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  slaMinutes INTEGER NOT NULL DEFAULT 10
);
CREATE INDEX IF NOT EXISTS idx_ws_wfId ON WorkflowSteps(workflowId);

CREATE TABLE IF NOT EXISTS WorkflowStepChecklists (
  id TEXT PRIMARY KEY,
  workflowStepId TEXT NOT NULL,
  label TEXT NOT NULL,
  sortOrder INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_wsc_stepId ON WorkflowStepChecklists(workflowStepId);

-- 5. Đơn hàng & Bảng con (1-N)
CREATE TABLE IF NOT EXISTS Orders (
  id TEXT PRIMARY KEY,
  orderCode TEXT NOT NULL,
  tableId TEXT DEFAULT '',
  tableName TEXT DEFAULT '',
  orderType TEXT NOT NULL DEFAULT 'dine_in',
  guestName TEXT DEFAULT 'Khách QR',
  note TEXT DEFAULT '',
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'processing',
  paymentStatus TEXT NOT NULL DEFAULT 'unpaid',
  paymentMethod TEXT DEFAULT '',
  currentStepId TEXT NOT NULL DEFAULT 'receive',
  workflowId TEXT DEFAULT '',
  createdBy TEXT DEFAULT 'guest_qr',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON Orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_tableId ON Orders(tableId);
CREATE INDEX IF NOT EXISTS idx_orders_createdAt ON Orders(createdAt);

CREATE TABLE IF NOT EXISTS OrderItems (
  id TEXT PRIMARY KEY,
  orderId TEXT NOT NULL,
  menuItemId TEXT DEFAULT '',
  name TEXT NOT NULL,
  unitPrice REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  selectedOptionsText TEXT DEFAULT '',
  note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_oi_orderId ON OrderItems(orderId);

CREATE TABLE IF NOT EXISTS OrderStepHistory (
  id TEXT PRIMARY KEY,
  orderId TEXT NOT NULL,
  stepId TEXT DEFAULT '',
  nextStepId TEXT DEFAULT '',
  action TEXT NOT NULL,
  actorName TEXT DEFAULT '',
  actedAt TEXT NOT NULL,
  note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_osh_orderId ON OrderStepHistory(orderId);

CREATE TABLE IF NOT EXISTS OrderChecklistStates (
  id TEXT PRIMARY KEY,
  orderId TEXT NOT NULL,
  stepKey TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ocs_orderId ON OrderChecklistStates(orderId);

CREATE TABLE IF NOT EXISTS OrderIssues (
  id TEXT PRIMARY KEY,
  orderId TEXT NOT NULL,
  stepId TEXT DEFAULT '',
  type TEXT DEFAULT 'other',
  message TEXT NOT NULL,
  reportedBy TEXT DEFAULT '',
  reportedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oiss_orderId ON OrderIssues(orderId);

-- 6. Tài liệu, Bảng tin, Nhật ký, Telegram
CREATE TABLE IF NOT EXISTS Documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  url TEXT DEFAULT '',
  driveFileId TEXT DEFAULT '',
  fileName TEXT DEFAULT '',
  description TEXT DEFAULT '',
  uploadedBy TEXT DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  level TEXT DEFAULT 'info',
  pinned INTEGER NOT NULL DEFAULT 0,
  authorName TEXT DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS AuditLogs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  actorEmail TEXT DEFAULT '',
  actorName TEXT DEFAULT '',
  eventType TEXT NOT NULL,
  targetType TEXT DEFAULT '',
  targetId TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  detailNote TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON AuditLogs(timestamp);

CREATE TABLE IF NOT EXISTS TelegramSubscribers (
  chatId TEXT PRIMARY KEY,
  username TEXT DEFAULT '',
  firstName TEXT DEFAULT '',
  lastName TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  notifyNewOrder INTEGER NOT NULL DEFAULT 1,
  notifyStep INTEGER NOT NULL DEFAULT 1,
  notifyIssue INTEGER NOT NULL DEFAULT 1,
  notifyReport INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

-- Lưu trữ cặp (orderId -> chatId/messageId) để đồng bộ sửa tin nhắn Telegram theo thời gian thực
CREATE TABLE IF NOT EXISTS TelegramOrderMessages (
  id TEXT PRIMARY KEY,
  orderId TEXT NOT NULL,
  chatId TEXT NOT NULL,
  messageId INTEGER NOT NULL,
  canAct INTEGER NOT NULL DEFAULT 0,
  stepId TEXT DEFAULT '',
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tom_orderId ON TelegramOrderMessages(orderId);

-- Chống spam gọi nhân viên / tính tiền (60s)
CREATE TABLE IF NOT EXISTS RateLimits (
  key TEXT PRIMARY KEY,
  expiresAt INTEGER NOT NULL
);

-- Lưu trữ ảnh món ăn đã nén trực tiếp trên D1 (0đ, không cần thẻ R2 / API key)
CREATE TABLE IF NOT EXISTS MediaFiles (
  id TEXT PRIMARY KEY,
  fileName TEXT DEFAULT '',
  mimeType TEXT DEFAULT 'image/jpeg',
  dataBase64 TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

-- 7. Cấu hình dạng Key-Value & Ngày nghỉ lễ
CREATE TABLE IF NOT EXISTS Settings (
  key TEXT PRIMARY KEY,
  value TEXT DEFAULT '',
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Holidays (
  id TEXT PRIMARY KEY,
  holidayDate TEXT NOT NULL,
  label TEXT DEFAULT ''
);

-- ============================================================
-- DỮ LIỆU KHỞI TẠO MẶC ĐỊNH
-- ============================================================
INSERT OR IGNORE INTO Settings (key, value, updatedAt) VALUES
  ('storeName', 'OrderQR Bistro', '2026-01-01T00:00:00.000Z'),
  ('tagline', 'Gọi món nhanh bằng mã QR', '2026-01-01T00:00:00.000Z'),
  ('currency', 'VND', '2026-01-01T00:00:00.000Z'),
  ('dailyReportHour', '22', '2026-01-01T00:00:00.000Z'),
  ('slaCheckMinutes', '15', '2026-01-01T00:00:00.000Z'),
  ('skipEmptyReports', 'true', '2026-01-01T00:00:00.000Z'),
  ('ordersVersion', '1', '2026-01-01T00:00:00.000Z');

-- Quy trình mặc định (Quán nhỏ: Khách -> NV xác nhận -> Bếp -> Thu tiền)
INSERT OR IGNORE INTO Workflows (id, name, orderType, active, isDefault, updatedAt) VALUES
  ('wf_dine_in', 'Quán nhỏ (Tại bàn)', 'dine_in', 1, 1, '2026-01-01T00:00:00.000Z'),
  ('wf_takeaway', 'Quán nhỏ (Mang đi)', 'takeaway', 1, 0, '2026-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO WorkflowSteps (id, workflowId, stepId, name, stepOrder, enabled, slaMinutes) VALUES
  ('wfs_di_1', 'wf_dine_in', 'receive', 'Xác nhận đơn', 1, 1, 5),
  ('wfs_di_2', 'wf_dine_in', 'kitchen', 'Bếp / Pha chế', 2, 1, 15),
  ('wfs_di_3', 'wf_dine_in', 'payment', 'Thanh toán', 3, 1, 10),
  ('wfs_ta_1', 'wf_takeaway', 'receive', 'Xác nhận đơn', 1, 1, 5),
  ('wfs_ta_2', 'wf_takeaway', 'kitchen', 'Bếp / Pha chế', 2, 1, 15),
  ('wfs_ta_3', 'wf_takeaway', 'payment', 'Thanh toán', 3, 1, 10);

-- Loại thực đơn mẫu
INSERT OR IGNORE INTO MenuCategories (id, name, sortOrder, description, updatedAt) VALUES
  ('cat_drinks', 'Đồ uống', 1, 'Nước ngọt, trà, cà phê', '2026-01-01T00:00:00.000Z'),
  ('cat_food', 'Món chính', 2, 'Cơm, bún, phở, đồ ăn', '2026-01-01T00:00:00.000Z');

-- Bàn mẫu
INSERT OR IGNORE INTO Tables (id, code, name, area, capacity, status, activeOrderId, updatedAt) VALUES
  ('tbl_b01', 'B01', 'Bàn 01', 'Tầng 1', 4, 'available', '', '2026-01-01T00:00:00.000Z'),
  ('tbl_b02', 'B02', 'Bàn 02', 'Tầng 1', 4, 'available', '', '2026-01-01T00:00:00.000Z'),
  ('tbl_b03', 'B03', 'Bàn 03', 'Tầng 1', 6, 'available', '', '2026-01-01T00:00:00.000Z');
