export function formatNumber(amount: number | string | null | undefined): string {
  const n = Number(amount || 0);
  if (Number.isNaN(n)) return '0';
  return new Intl.NumberFormat('vi-VN').format(Math.round(n));
}

export function formatNumberInput(val: number | string | null | undefined): string {
  const digits = String(val ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits || digits === '0') return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function parseNumberInput(raw: string): number {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

export function formatVnd(amount: number): string {
  return formatNumber(amount) + ' ₫';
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
  // Nếu là ảnh -> tự động nén & thu nhỏ tối đa 1000px (JPEG 0.78) giúp upload nhanh 0.3s & tiết kiệm 90% dung lượng!
  if (file.type && file.type.startsWith('image/') && file.type !== 'image/gif' && file.type !== 'image/svg+xml') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được file ảnh'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(String(reader.result || ''));
        img.onload = () => {
          try {
            const maxDim = 1000;
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (w > maxDim || h > maxDim) {
              const ratio = Math.min(maxDim / w, maxDim / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(String(reader.result || ''));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.78));
          } catch {
            resolve(String(reader.result || ''));
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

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
  isSuperAdmin?: boolean;
  permissions?: { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean };
}): string {
  if (user.isSuperAdmin) return 'Super Admin';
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

export const STORE_PLAN_OPTIONS = [
  { id: 'trial_7d', label: 'Dùng thử 7 ngày', days: 7, badgeCls: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: '1m', label: 'Gói 1 tháng', days: 30, badgeCls: 'bg-sky-50 text-sky-800 border-sky-200' },
  { id: '3m', label: 'Gói 3 tháng', days: 90, badgeCls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { id: '6m', label: 'Gói 6 tháng', days: 180, badgeCls: 'bg-violet-50 text-violet-800 border-violet-200' },
  { id: '1y', label: 'Gói 1 năm', days: 365, badgeCls: 'bg-amber-50 text-amber-800 border-amber-200' },
  { id: '2y', label: 'Gói 2 năm', days: 730, badgeCls: 'bg-orange-50 text-orange-800 border-orange-200' },
  { id: 'lifetime', label: 'Vĩnh viễn', days: 0, badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
] as const;

export function getStorePlanMeta(plan?: string, expiresAt?: string): { label: string; badgeCls: string } {
  const key = String(plan || '').toLowerCase();
  const found = STORE_PLAN_OPTIONS.find((p) => p.id === key);
  if (found) return { label: found.label, badgeCls: found.badgeCls };
  if (!expiresAt) return { label: 'Vĩnh viễn', badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  if (key === 'free') return { label: 'Dùng thử (Free)', badgeCls: 'bg-slate-100 text-slate-700 border-slate-200' };
  return { label: 'Gói Pro', badgeCls: 'bg-amber-50 text-amber-800 border-amber-200' };
}

export const STORE_FEATURE_OPTIONS = [
  { id: 'tables', label: 'Bàn & Mã QR' },
  { id: 'orders', label: 'Đơn hàng & Bếp' },
  { id: 'menu', label: 'Thực đơn' },
  { id: 'accounts', label: 'Tài khoản quán' },
  { id: 'notifications', label: 'Thông báo điện thoại' },
  { id: 'backup', label: 'Sao lưu Excel' },
  { id: 'audit', label: 'Nhật ký hoạt động' },
] as const;

export const STORE_WORKFLOW_PRESETS = [
  { id: 'lean', label: 'Quán nhỏ (Gọn)', desc: 'Bếp / Pha chế → Thanh toán' },
  { id: 'standard', label: 'Chuẩn (Khuyên dùng)', desc: 'Xác nhận đơn → Bếp / Pha chế → Thanh toán' },
  { id: 'full', label: 'Đầy đủ', desc: 'Xác nhận → Bếp → Phục vụ → Thanh toán' },
] as const;

export function getStoreWorkflowLabel(preset?: string): string {
  return STORE_WORKFLOW_PRESETS.find((p) => p.id === preset)?.label || 'Chuẩn (Khuyên dùng)';
}
