export type RolePreset = 'kitchen' | 'cashier' | 'waiter' | 'manager' | 'custom';

export interface UserPermissions {
  steps: string[]; // e.g., ['receive', 'kitchen', 'serve', 'payment']
  manageGeneral: boolean;
  adminAccounts: boolean;
}

export interface StoreGpsSettings {
  enabled: boolean;
  lat: number;
  lng: number;
  radius: number;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  department: string;
  status: 'pending' | 'active' | 'locked';
  rolePreset: RolePreset;
  storeId?: string;
  isSuperAdmin?: boolean;
  storeFeatures?: string[];
  storeWorkflowPreset?: string;
  isOnShift?: boolean;
  hourlyRate?: number;
  lastCheckInAt?: string;
  outOfRangeSince?: string;
  storeGps?: StoreGpsSettings;
  permissions: UserPermissions;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceLog {
  id: string;
  userId: string;
  storeId: string;
  checkInAt: string;
  checkOutAt: string;
  durationMinutes: number;
  hourlyRate: number;
  earnedAmount: number;
  note: string;
  updatedAt: string;
  fullName?: string;
  email?: string;
}

export interface StoreItem {
  id: string;
  slug: string;
  name: string;
  ownerName: string;
  ownerPhone: string;
  status: 'active' | 'locked';
  plan: string;
  expiresAt: string;
  features?: string[];
  workflowPreset?: string;
  createdAt: string;
  updatedAt: string;
  counts?: {
    users: number;
    menu: number;
    orders: number;
    tables: number;
  };
}

export interface TableItem {
  id: string;
  code: string;
  name: string;
  area: string;
  capacity: number;
  status: 'available' | 'occupied' | 'waiting_payment';
  activeOrderId?: string;
  updatedAt: string;
}

export interface MenuOptionGroup {
  name: string;
  type: 'single' | 'multi';
  choices: { label: string; extraPrice: number }[];
}

export interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  description?: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  description: string;
  imageUrl: string;
  images?: string[];
  options: MenuOptionGroup[];
  available: boolean;
  featured: boolean;
  updatedAt: string;
}

export interface WorkflowStep {
  id: string;
  name: string;
  order: number;
  enabled: boolean;
  slaMinutes: number;
  checklist: string[];
}

export interface Workflow {
  id: string;
  name: string;
  orderType: 'dine_in' | 'takeaway';
  active: boolean;
  isDefault: boolean;
  steps: WorkflowStep[];
  updatedAt: string;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  selectedOptions?: string[];
  note?: string;
}

export interface StepHistoryEntry {
  stepId: string;
  nextStepId?: string;
  action: 'created' | 'advanced' | 'returned' | 'completed';
  by: string;
  at: string;
  note?: string;
}

export interface OrderIssue {
  id: string;
  stepId: string;
  type: 'out_of_stock' | 'delay' | 'wrong_item' | 'other';
  message: string;
  by: string;
  at: string;
}

export interface Order {
  id: string;
  orderCode: string;
  tableId: string;
  tableName: string;
  orderType: 'dine_in' | 'takeaway';
  guestName: string;
  note: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  total: number;
  status: 'processing' | 'completed' | 'cancelled';
  paymentStatus: 'unpaid' | 'paid';
  paymentMethod: string;
  currentStepId: string;
  stepHistory: StepHistoryEntry[];
  checklist: Record<string, boolean>;
  issues: OrderIssue[];
  workflowId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  category: string;
  url: string;
  driveFileId?: string;
  fileName?: string;
  description: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  level: 'info' | 'warning' | 'promo';
  pinned: boolean;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorEmail: string;
  actorName: string;
  eventType: string;
  targetType: string;
  targetId: string;
  summary: string;
  detailJson: string;
}

export interface PushSubscriptionItem {
  endpoint: string;
  userId: string;
  deviceLabel: string;
  notifyNewOrder: boolean;
  notifyStep: boolean;
  notifyIssue: boolean;
  notifyReport: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  storeId?: string;
  storeSlug?: string;
  storeName: string;
  tagline: string;
  currency: string;
  holidays: string[];
  dailyReportHour: number;
  slaCheckMinutes: number;
  skipEmptyReports: boolean;
  bankCode?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
}

export type AppTab =
  | 'dashboard'
  | 'orders'
  | 'menu'
  | 'tables'
  | 'workflows'
  | 'documents'
  | 'audit'
  | 'accounts'
  | 'payroll'
  | 'notifications'
  | 'quota'
  | 'stores'
  | 'settings'
  | 'backup';

export const ROLE_PRESETS: Record<Exclude<RolePreset, 'custom'>, { label: string; desc: string; permissions: UserPermissions }> = {
  kitchen: {
    label: 'Bếp / Pha chế',
    desc: 'Xử lý bước Bếp & báo cáo hết món',
    permissions: { steps: ['kitchen'], manageGeneral: false, adminAccounts: false },
  },
  waiter: {
    label: 'Phục vụ',
    desc: 'Tiếp nhận đơn & giao món tại bàn',
    permissions: { steps: ['receive', 'serve'], manageGeneral: false, adminAccounts: false },
  },
  cashier: {
    label: 'Thu ngân',
    desc: 'Tiếp nhận đơn, thanh toán & chốt bill',
    permissions: { steps: ['receive', 'payment'], manageGeneral: false, adminAccounts: false },
  },
  manager: {
    label: 'Quản lý',
    desc: 'Toàn quyền xử lý, cấu hình & duyệt tài khoản',
    permissions: { steps: ['receive', 'kitchen', 'serve', 'payment'], manageGeneral: true, adminAccounts: true },
  },
};
