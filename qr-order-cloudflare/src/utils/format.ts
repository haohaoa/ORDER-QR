export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0)) + ' ₫';
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function elapsedMinutes(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.round(ms / 60000));
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được file'));
    reader.readAsDataURL(file);
  });
}

export function canPerformStep(
  perms: { steps?: string[]; manageGeneral?: boolean } | undefined,
  stepId: string
): boolean {
  if (!perms) return false;
  if (perms.manageGeneral) return true;
  return Array.isArray(perms.steps) && perms.steps.includes(stepId);
}

export function hasAnyWritePermission(
  perms: { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean } | undefined
): boolean {
  if (!perms) return false;
  return !!(perms.manageGeneral || perms.adminAccounts || (perms.steps && perms.steps.length > 0));
}

/**
 * Chuyển mọi link ảnh Google Drive cũ (/uc?export=view, /file/d/ID/view, open?id=ID)
 * sang endpoint thumbnail công khai ổn định để luôn hiển thị được trong thẻ <img>.
 */
export function normalizeDriveImageUrl(rawUrl?: string, width = 480): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('data:')) return url;

  const matchFileD = url.match(/drive\.google\.com\/file\/d\/([^/]+)/i);
  if (matchFileD?.[1]) {
    return `https://drive.google.com/thumbnail?id=${matchFileD[1]}&sz=w${width}`;
  }
  const matchIdParam = url.match(/drive\.google\.com\/(?:uc|open|thumbnail)\?[^#]*\bid=([^&#]+)/i);
  if (matchIdParam?.[1]) {
    return `https://drive.google.com/thumbnail?id=${matchIdParam[1]}&sz=w${width}`;
  }
  return url;
}

/**
 * Lấy danh sách các bước ĐANG BẬT trong các quy trình hoạt động (Ưu tiên quy trình Mặc định / Ăn tại bàn).
 * Dùng để đồng bộ động toàn bộ quyền tạo tài khoản (RBAC), bộ lọc đơn hàng & nút thao tác.
 */
export function getActiveWorkflowSteps(
  workflows: { active?: boolean; isDefault?: boolean; orderType?: string; steps?: { id: string; name: string; order: number; enabled: boolean }[] }[]
): { id: string; name: string }[] {
  const activeWfs = (workflows || []).filter((w) => w.active !== false);
  const primary =
    activeWfs.find((w) => w.isDefault) ||
    activeWfs.find((w) => w.orderType === 'dine_in') ||
    activeWfs[0];

  if (!primary || !Array.isArray(primary.steps) || primary.steps.length === 0) {
    return [
      { id: 'receive', name: 'Xác nhận / Sửa món' },
      { id: 'kitchen', name: 'Bếp / Pha chế' },
      { id: 'serve', name: 'Phục vụ / Giao món' },
      { id: 'payment', name: 'Tính tiền / Thu ngân' },
    ];
  }

  return primary.steps
    .filter((s) => s.enabled !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((s) => ({ id: s.id, name: s.name }));
}

/**
 * Kiểm tra hệ thống có đang chạy MÔ HÌNH TINH GỌN (bỏ qua bước Nhân viên xác nhận,
 * Bếp/Pha chế làm tất cả: xác nhận món, sửa SL/option, duyệt tất cả, thanh toán & đóng bàn).
 */
export function isLeanWorkflow(
  workflows: { active?: boolean; isDefault?: boolean; orderType?: string; steps?: { id: string; name: string; order: number; enabled: boolean }[] }[]
): boolean {
  const steps = getActiveWorkflowSteps(workflows);
  return steps.length > 0 && !steps.some((s) => s.id === 'receive') && steps.some((s) => s.id === 'kitchen');
}

/**
 * Hiển thị tên chức vụ tiếng Việt rõ ràng của tài khoản đang đăng nhập.
 */
export function getUserRoleLabel(user: {
  rolePreset?: string;
  permissions?: { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean };
}): string {
  const p = user.permissions || {};
  if (p.adminAccounts && p.manageGeneral) return 'Chủ quán / Quản lý';
  if (p.manageGeneral) return 'Quản lý chung';
  const presetMap: Record<string, string> = {
    kitchen: 'Bếp / Pha chế',
    waiter: 'Nhân viên Phục vụ',
    cashier: 'Thu ngân',
    manager: 'Chủ quán / Quản lý',
  };
  if (user.rolePreset && presetMap[user.rolePreset]) return presetMap[user.rolePreset];
  const steps = p.steps || [];
  if (steps.length === 0) return 'Chỉ xem';
  const stepNames: Record<string, string> = {
    receive: 'Tiếp nhận đơn',
    kitchen: 'Bếp / Pha chế',
    serve: 'Phục vụ',
    payment: 'Thu ngân',
  };
  return steps.map((s) => stepNames[s] || s).join(' • ');
}

export const VN_BANKS = [
  { code: 'VCB', name: 'Vietcombank' },
  { code: 'MB', name: 'MB Bank' },
  { code: 'TCB', name: 'Techcombank' },
  { code: 'ACB', name: 'ACB' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'ICB', name: 'VietinBank' },
  { code: 'VPB', name: 'VPBank' },
  { code: 'TPB', name: 'TPBank' },
  { code: 'STB', name: 'Sacombank' },
  { code: 'VBA', name: 'Agribank' },
  { code: 'SHB', name: 'SHB' },
  { code: 'MSB', name: 'MSB' },
];

export function buildVietQrUrl(params: {
  bankCode?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
  amount: number;
  memo: string;
}): string {
  const code = String(params.bankCode || '').trim().toUpperCase();
  const acc = String(params.bankAccountNo || '').trim().replace(/\s+/g, '');
  if (!code || !acc) return '';
  const amt = Math.max(0, Math.round(params.amount || 0));
  const name = encodeURIComponent(String(params.bankAccountName || '').trim());
  const addInfo = encodeURIComponent(String(params.memo || '').trim().slice(0, 50));
  return `https://img.vietqr.io/image/${code}-${acc}-compact2.png?amount=${amt}&addInfo=${addInfo}&accountName=${name}`;
}
