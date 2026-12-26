import React, { useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, Send, Smartphone, Trash2, Volume2 } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { playOrderChime, unlockOrderBell } from '../../utils/sound';
import type { PushSubscriptionItem, User } from '../../types';
import { formatTimeShort } from '../../utils/format';
import {
  detectDeviceLabel,
  getCurrentPushSubscription,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from '../../utils/push';
import { useDialog } from '../AppDialogProvider';

interface PushNotificationsTabProps {
  user: User;
  vapidPublicKey: string;
  subscriptions: PushSubscriptionItem[];
  onRefresh: () => void;
}

export const PushNotificationsTab: React.FC<PushNotificationsTabProps> = ({
  user,
  vapidPublicKey,
  subscriptions,
  onRefresh,
}) => {
  const { toast, confirm } = useDialog();
  const [currentEndpoint, setCurrentEndpoint] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const [notifyNewOrder, setNotifyNewOrder] = useState(true);
  const [notifyStep, setNotifyStep] = useState(true);
  const [notifyIssue, setNotifyIssue] = useState(true);
  const [notifyReport, setNotifyReport] = useState(true);

  const supported = isPushSupported();
  const iosNeedsInstall = isIosDevice() && !isStandalonePwa();

  useEffect(() => {
    void getCurrentPushSubscription().then((sub) => {
      setCurrentEndpoint(sub?.endpoint || '');
    });
  }, []);

  const isCurrentEnabled = Boolean(currentEndpoint);

  const handleEnable = async () => {
    setBusy(true);
    const res = await subscribeCurrentDevice({
      vapidPublicKey,
      deviceLabel: detectDeviceLabel(user.fullName),
      notifyNewOrder,
      notifyStep,
      notifyIssue,
      notifyReport,
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.error || 'Không bật được thông báo điện thoại', 'error');
      return;
    }
    setCurrentEndpoint(res.subscription?.endpoint || '');
    toast('Đã bật thông báo đẩy cho thiết bị này!', 'success');
    onRefresh();
  };

  const handleDisable = async () => {
    setBusy(true);
    await unsubscribeCurrentDevice();
    setBusy(false);
    setCurrentEndpoint('');
    toast('Đã tắt thông báo đẩy trên thiết bị này.', 'info');
    onRefresh();
  };

  const handleTest = async (endpoint?: string) => {
    setTesting(true);
    const res = await apiRequest<{ sentCount?: number }>('sendTestPush', endpoint ? { endpoint } : {});
    setTesting(false);
    if (!res.ok) {
      toast(res.error || 'Gửi thử thất bại', 'error');
      return;
    }
    toast(`Đã gửi thông báo thử tới ${res.sentCount || 1} thiết bị!`, 'success');
  };

  const handleDeleteDevice = async (sub: PushSubscriptionItem) => {
    const ok = await confirm('Gỡ thiết bị nhận thông báo', `Xóa thiết bị "${sub.deviceLabel}"?`, {
      danger: true,
      confirmText: 'Xóa',
    });
    if (!ok) return;
    const res = await apiRequest('deletePushSubscription', { endpoint: sub.endpoint });
    if (!res.ok) {
      toast(res.error || 'Không xóa được thiết bị', 'error');
      return;
    }
    if (sub.endpoint === currentEndpoint) setCurrentEndpoint('');
    toast('Đã gỡ thiết bị.', 'success');
    onRefresh();
  };

  return (
    <div className="space-y-4 max-w-3xl">
      {/* Main action card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                isCurrentEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
              }`}
            >
              {isCurrentEnabled ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Thông báo đẩy điện thoại</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Nhận chuông &amp; thông báo ngay cả khi tắt màn hình — đẩy trực tiếp qua PWA trên iPhone, Android và máy tính.
              </p>
            </div>
          </div>
          {isCurrentEnabled && (
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" /> Đang bật
            </span>
          )}
        </div>

        {iosNeedsInstall && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
            <b>Trên iPhone:</b> Vui lòng bấm nút <b>Chia sẻ (↑)</b> trong Safari → <b>Thêm vào MH chính</b>, sau đó mở app từ màn hình chính rồi quay lại đây để bấm <b>Bật thông báo điện thoại</b>.
          </div>
        )}

        {!supported && !iosNeedsInstall && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            Trình duyệt hiện tại không hỗ trợ Web Push. Hãy dùng Chrome (Android/PC), Edge hoặc Safari (iPhone đã cài lên màn hình chính).
          </div>
        )}

        {/* Loại thông báo muốn nhận */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={notifyNewOrder} onChange={(e) => setNotifyNewOrder(e.target.checked)} />
            <span>Đơn mới</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={notifyStep} onChange={(e) => setNotifyStep(e.target.checked)} />
            <span>Chuyển bước</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={notifyIssue} onChange={(e) => setNotifyIssue(e.target.checked)} />
            <span>Gọi NV / Hủy</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={notifyReport} onChange={(e) => setNotifyReport(e.target.checked)} />
            <span>Chốt ca 22h</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isCurrentEnabled ? (
            <button
              onClick={handleEnable}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-amber-600 transition cursor-pointer disabled:opacity-60"
            >
              <Bell className="h-4 w-4 text-amber-400" />
              {busy ? 'Đang kích hoạt...' : '🔔 Bật thông báo điện thoại'}
            </button>
          ) : (
            <>
              <button
                onClick={handleEnable}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cập nhật lựa chọn
              </button>
              <button
                onClick={() => handleTest(currentEndpoint)}
                disabled={testing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" /> {testing ? 'Đang gửi...' : 'Gửi thử máy này'}
              </button>
              <button
                onClick={() => {
                  unlockOrderBell();
                  playOrderChime(true);
                  toast('Đang phát chuông báo đơn mới (3 hồi kéo dài)!', 'info');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" /> Nghe thử chuông
              </button>
              <button
                onClick={handleDisable}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <BellOff className="h-3.5 w-3.5" /> Tắt trên máy này
              </button>
            </>
          )}
        </div>
      </div>

      {/* Connected devices */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            Thiết bị đang nhận thông báo ({subscriptions.length})
          </h3>
          {subscriptions.length > 0 && (
            <button
              onClick={() => handleTest()}
              disabled={testing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Send className="h-3 w-3" /> Thử tất cả
            </button>
          )}
        </div>

        {subscriptions.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Chưa có thiết bị nào bật thông báo. Hãy bấm <b>🔔 Bật thông báo điện thoại</b> ở trên!
          </p>
        ) : (
          <div className="space-y-2">
            {subscriptions.map((sub) => {
              const isMe = sub.endpoint === currentEndpoint;
              return (
                <div
                  key={sub.endpoint}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                    isMe ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Smartphone className={`h-4 w-4 shrink-0 ${isMe ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-900">{sub.deviceLabel}</span>
                        {isMe && (
                          <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                            Máy này
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {[
                          sub.notifyNewOrder && 'Đơn mới',
                          sub.notifyStep && 'Chuyển bước',
                          sub.notifyIssue && 'Gọi NV/Hủy',
                          sub.notifyReport && 'Chốt ca',
                        ]
                          .filter(Boolean)
                          .join(' • ')}{' '}
                        • {formatTimeShort(sub.updatedAt)}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteDevice(sub)}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    title="Gỡ thiết bị"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
