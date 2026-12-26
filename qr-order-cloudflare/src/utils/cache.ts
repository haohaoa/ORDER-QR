/**
 * Bộ nhớ tạm trình duyệt (Stale-While-Revalidate):
 * - Lần sau mở lại ứng dụng: hiển thị ngay lập tức dữ liệu đã lưu (0ms).
 * - Chạy ngầm gọi máy chủ bên dưới và âm thầm cập nhật dữ liệu mới, không gây giật/đơ.
 */

export const CACHE_KEYS = {
  PUBLIC_MENU: 'orderqr_cache_public_v1',
  STAFF_WORKSPACE: 'orderqr_cache_staff_v1',
} as const;

export function readCache<T>(key: string, maxAgeMs = 7 * 24 * 60 * 60 * 1000): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed || parsed.data === undefined) return null;
    if (maxAgeMs > 0 && parsed.savedAt && Date.now() - parsed.savedAt > maxAgeMs) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, data: T): void {
  try {
    const payload = JSON.stringify({ savedAt: Date.now(), data });
    window.localStorage.setItem(key, payload);
  } catch {
    // Bỏ qua êm nếu trình duyệt đầy dung lượng hoặc chế độ ẩn danh chặn localStorage
  }
}

export function removeCache(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
