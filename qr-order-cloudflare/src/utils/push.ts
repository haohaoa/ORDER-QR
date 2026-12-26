// Helper quản lý đăng ký thông báo đẩy nền (Web Push API) trên trình duyệt / PWA
import { apiRequest } from '../services/api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
}

export function detectDeviceLabel(userName: string): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'Thiết bị';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS/i.test(ua)) os = 'Mac';
  return `${userName} (${os})`;
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

const OPT_OUT_KEY = 'orderqr_push_opted_out';

export function isPushOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPushOptedOut(val: boolean): void {
  try {
    if (val) localStorage.setItem(OPT_OUT_KEY, '1');
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // ignore
  }
}

export async function subscribeCurrentDevice(opts: {
  vapidPublicKey?: string;
  deviceLabel: string;
  notifyNewOrder?: boolean;
  notifyStep?: boolean;
  notifyIssue?: boolean;
  notifyReport?: boolean;
}): Promise<{ ok: boolean; subscription?: PushSubscription; error?: string }> {
  if (!isPushSupported()) {
    if (isIosDevice() && !isStandalonePwa()) {
      return {
        ok: false,
        error: 'Trên iPhone: bấm Chia sẻ (↑) → Thêm vào MH chính, rồi mở app từ màn hình chính để bật thông báo.',
      };
    }
    return { ok: false, error: 'Trình duyệt này không hỗ trợ thông báo đẩy Web Push.' };
  }

  // BẮT BUỘC gọi Notification.requestPermission() ĐẦU TIÊN (trước mọi await fetch)
  // để không làm mất "user gesture" trên iOS Safari / Chrome!
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      error: 'Bạn đã từ chối quyền thông báo. Vui lòng vào Cài đặt điện thoại → OrderQR → Thông báo để cho phép lại.',
    };
  }

  let publicKey = opts.vapidPublicKey || '';
  if (!publicKey) {
    const kr = await apiRequest<{ publicKey?: string }>('getVapidPublicKey');
    if (!kr.ok || !kr.publicKey) {
      return { ok: false, error: kr.error || 'Server chưa cấu hình khóa thông báo VAPID.' };
    }
    publicKey = kr.publicKey;
  }

  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
    }

    const saveRes = await apiRequest('savePushSubscription', {
      subscription: sub.toJSON(),
      deviceLabel: opts.deviceLabel,
      notifyNewOrder: opts.notifyNewOrder !== false,
      notifyStep: opts.notifyStep !== false,
      notifyIssue: opts.notifyIssue !== false,
      notifyReport: opts.notifyReport !== false,
    });

    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error || 'Không lưu được đăng ký thông báo lên server.' };
    }

    setPushOptedOut(false);
    return { ok: true, subscription: sub };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Trình duyệt hiện tại không hỗ trợ dịch vụ thông báo đẩy.',
    };
  }
}

export async function unsubscribeCurrentDevice(): Promise<{ ok: boolean; error?: string }> {
  setPushOptedOut(true);
  const sub = await getCurrentPushSubscription();
  if (!sub) return { ok: true };
  const endpoint = sub.endpoint;
  await apiRequest('deletePushSubscription', { endpoint });
  await sub.unsubscribe().catch(() => null);
  return { ok: true };
}
