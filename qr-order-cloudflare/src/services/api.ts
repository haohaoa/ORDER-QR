import { mockApiCall } from './mockDb';

declare global {
  interface Window {
    google?: {
      script?: {
        run?: {
          withSuccessHandler: (cb: (res: string) => void) => {
            withFailureHandler: (errCb: (err: Error) => void) => {
              apiCall: (payloadJson: string) => void;
            };
          };
        };
      };
    };
  }
}

const TOKEN_KEY = 'orderqr_session_token';
const ACTIVE_STORE_KEY = 'orderqr_super_active_store';
const ACTIVE_STORE_NAME_KEY = 'orderqr_super_active_store_name';

export function getActiveStoreId(): string {
  try {
    return localStorage.getItem(ACTIVE_STORE_KEY) || '';
  } catch {
    return '';
  }
}

export function getActiveStoreName(): string {
  try {
    return localStorage.getItem(ACTIVE_STORE_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setActiveStore(storeId: string, storeName = ''): void {
  try {
    if (storeId) {
      localStorage.setItem(ACTIVE_STORE_KEY, storeId);
      localStorage.setItem(ACTIVE_STORE_NAME_KEY, storeName || storeId);
    } else {
      localStorage.removeItem(ACTIVE_STORE_KEY);
      localStorage.removeItem(ACTIVE_STORE_NAME_KEY);
    }
  } catch {
    // ignore
  }
}

export function getGuestStoreSlugFromUrl(): string {
  try {
    return (new URLSearchParams(window.location.search).get('store') || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

const PUBLIC_STORE_ACTIONS = new Set([
  'getPublicData',
  'getTableOrders',
  'createGuestOrder',
  'guestCallStaff',
  'cancelGuestOrderItem',
]);

/**
 * Các action chỉ đọc (không khóa màn hình chặn thao tác)
 */
const READ_ACTIONS = new Set([
  'ping',
  'getPublicData',
  'getTableOrders',
  'loadInitialData',
  'loadTabData',
  'checkOrdersVersion',
  'getVapidPublicKey',
  'listPushSubscriptions',
  'getSystemUsage',
  'listStores',
  'listUsers',
  'authMe',
]);

/**
 * Nhãn hiển thị trực quan khi đang xử lý từng action
 */
const ACTION_LABELS: Record<string, string> = {
  authSendOtp: 'Đang gửi mã OTP về email...',
  authRegister: 'Đang đăng ký tài khoản...',
  authLogin: 'Đang xác thực đăng nhập...',
  authLogout: 'Đang đăng xuất...',
  createGuestOrder: 'Đang gửi đơn hàng xuống bếp...',
  cancelGuestOrderItem: 'Đang hủy món chưa duyệt...',
  guestCallStaff: 'Đang gửi thông báo tới nhân viên...',
  createOrder: 'Đang tạo đơn hàng mới...',
  advanceOrderStep: 'Đang chuyển bước đơn hàng...',
  approveAllPendingOrders: 'Đang duyệt tất cả đơn chờ...',
  returnOrderStep: 'Đang trả lại bước trước...',
  reportOrderIssue: 'Đang ghi nhận sự cố & cảnh báo...',
  updateOrderChecklist: 'Đang lưu checklist...',
  updateOrderPayment: 'Đang cập nhật thanh toán...',
  settleTable: 'Đang thanh toán & đóng bàn...',
  updateOrderItems: 'Đang cập nhật danh sách món...',
  cancelOrder: 'Đang hủy đơn hàng...',
  saveTable: 'Đang lưu thông tin bàn...',
  deleteTable: 'Đang xóa bàn...',
  saveMenuItem: 'Đang lưu món ăn...',
  deleteMenuItem: 'Đang xóa món ăn...',
  saveWorkflow: 'Đang lưu quy trình động...',
  deleteWorkflow: 'Đang xóa quy trình...',
  saveDocument: 'Đang lưu tài liệu...',
  deleteDocument: 'Đang xóa tài liệu...',
  saveAnnouncement: 'Đang đăng thông báo...',
  deleteAnnouncement: 'Đang xóa thông báo...',
  saveSettings: 'Đang lưu cài đặt hệ thống...',
  uploadFile: 'Đang tải ảnh lên...',
  createUser: 'Đang tạo tài khoản nhân viên...',
  updateUserAccess: 'Đang cập nhật phân quyền tài khoản...',
  deleteUser: 'Đang xóa tài khoản nhân viên...',
  savePushSubscription: 'Đang bật thông báo điện thoại...',
  deletePushSubscription: 'Đang tắt thông báo thiết bị...',
  sendTestPush: 'Đang gửi thông báo thử...',
  createStore: 'Đang tạo quán mới & khởi tạo dữ liệu...',
  updateStore: 'Đang cập nhật thông tin quán...',
  deleteStore: 'Đang xóa quán...',
  exportBackupJson: 'Đang chuẩn bị dữ liệu sao lưu...',
  importBackupJson: 'Đang khôi phục toàn bộ dữ liệu...',
};

export interface MutationLoadingState {
  active: boolean;
  count: number;
  label: string;
}

type LoadingListener = (state: MutationLoadingState) => void;
const loadingListeners = new Set<LoadingListener>();
const activeActions: { key: string; label: string }[] = [];
const inFlightKeys = new Set<string>();

function emitLoading() {
  const snapshot: MutationLoadingState = {
    active: activeActions.length > 0,
    count: activeActions.length,
    label: activeActions[activeActions.length - 1]?.label || 'Đang cập nhật dữ liệu...',
  };
  loadingListeners.forEach((fn) => fn(snapshot));
}

export function subscribeMutationLoading(listener: LoadingListener): () => void {
  loadingListeners.add(listener);
  listener({
    active: activeActions.length > 0,
    count: activeActions.length,
    label: activeActions[activeActions.length - 1]?.label || 'Đang cập nhật dữ liệu...',
  });
  return () => {
    loadingListeners.delete(listener);
  };
}

export function isGasEnvironment(): boolean {
  return typeof window !== 'undefined' && Boolean(window.google?.script?.run);
}

export function getSavedToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function apiRequest<T = any>(
  action: string,
  payload: Record<string, any> = {}
): Promise<T & { ok: boolean; error?: string; code?: string }> {
  const isMutation = !READ_ACTIONS.has(action);
  const showOverlay = isMutation;
  const dedupKey = `${action}::${JSON.stringify(payload || {})}`;

  if (showOverlay) {
    if (inFlightKeys.has(dedupKey)) {
      return {
        ok: false,
        error: 'Yêu cầu đang được xử lý, vui lòng không nhấn liên tục.',
        code: 'DUPLICATE_IN_FLIGHT',
      } as any;
    }
    inFlightKeys.add(dedupKey);
    activeActions.push({
      key: dedupKey,
      label: ACTION_LABELS[action] || 'Đang cập nhật dữ liệu...',
    });
    emitLoading();
  }

  const token = getSavedToken();
  const mergedPayload: Record<string, any> = { ...payload };
  if (PUBLIC_STORE_ACTIONS.has(action)) {
    const slug = getGuestStoreSlugFromUrl();
    if (slug && !mergedPayload.storeSlug && !mergedPayload.storeId) {
      mergedPayload.storeSlug = slug;
    }
  } else if (action !== 'authLogin' && action !== 'authLogout' && action !== 'authMe') {
    const activeStoreId = getActiveStoreId();
    if (activeStoreId && !mergedPayload.__storeId) {
      mergedPayload.__storeId = activeStoreId;
    }
  }

  const execute = async (): Promise<any> => {
    const cfApiUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL || '';
    if (cfApiUrl) {
      try {
        const resp = await fetch(cfApiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, payload: mergedPayload, token }),
        });
        const data = await resp.json();
        return data;
      } catch (e: any) {
        return { ok: false, error: e?.message || 'Lỗi kết nối Cloudflare Worker.' };
      }
    }
    if (isGasEnvironment()) {
      return new Promise((resolve) => {
        try {
          window.google!.script!.run!
            .withSuccessHandler((raw) => {
              try {
                resolve(JSON.parse(raw));
              } catch {
                resolve({ ok: false, error: 'Phản hồi JSON từ GAS không hợp lệ.' });
              }
            })
            .withFailureHandler((err) => {
              resolve({ ok: false, error: err?.message || 'Lỗi kết nối GAS.' });
            })
            .apiCall(JSON.stringify({ action, payload, token }));
        } catch (e: any) {
          resolve({ ok: false, error: e?.message || 'Lỗi gọi GAS.' });
        }
      });
    }
    return mockApiCall(action, payload, token);
  };

  try {
    return await execute();
  } finally {
    if (showOverlay) {
      inFlightKeys.delete(dedupKey);
      const idx = activeActions.findIndex((a) => a.key === dedupKey);
      if (idx !== -1) activeActions.splice(idx, 1);
      emitLoading();
    }
  }
}
