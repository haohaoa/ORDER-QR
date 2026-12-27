import React, { useState } from 'react';
import { motion } from 'motion/react';
import { BellRing, LogOut, RefreshCw, Smartphone } from 'lucide-react';
import {
  detectDeviceLabel,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeCurrentDevice,
} from '../utils/push';
import type { User } from '../types';
import { useDialog } from './AppDialogProvider';

interface PushSetupGateProps {
  user: User;
  vapidPublicKey?: string;
  onConfigured: () => void;
  onLogout: () => void;
}

export const PushSetupGate: React.FC<PushSetupGateProps> = ({
  user,
  vapidPublicKey,
  onConfigured,
  onLogout,
}) => {
  const { toast } = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const supported = isPushSupported();
  const iosNeedHomeScreen = isIosDevice() && !isStandalonePwa();
  const denied = supported && typeof Notification !== 'undefined' && Notification.permission === 'denied';

  const handleEnable = async () => {
    setBusy(true);
    setError('');
    const res = await subscribeCurrentDevice({
      vapidPublicKey: vapidPublicKey || undefined,
      deviceLabel: detectDeviceLabel(user.fullName),
      notifyNewOrder: true,
      notifyStep: true,
      notifyIssue: true,
      notifyReport: true,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Chưa thể bật thông báo trên thiết bị này.');
      return;
    }
    toast('Đã bật thông báo điện thoại thành công!', 'success');
    onConfigured();
  };

  const handleRecheck = () => {
    if (isPushSupported() && Notification.permission === 'granted') {
      void handleEnable();
    } else {
      setError('Thông báo vẫn chưa được bật. Vui lòng cho phép thông báo trong cài đặt điện thoại / trình duyệt rồi thử lại.');
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl space-y-5"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 shadow-inner">
          {iosNeedHomeScreen ? <Smartphone className="h-8 w-8" /> : <BellRing className="h-8 w-8" />}
        </div>

        <div className="space-y-1.5">
          <span className="inline-flex rounded-full bg-rose-100 px-3 py-0.5 text-[11px] font-bold text-rose-800">
            Bắt buộc thiết lập
          </span>
          <h2 className="text-xl font-black text-slate-900">Bật thông báo điện thoại</h2>
          <p className="text-xs leading-relaxed text-slate-600">
            Thông báo đơn hàng rất quan trọng để không bỏ lỡ đơn của khách.
            Vui lòng bật ngay trên thiết bị này trước khi vào hệ thống.
          </p>
        </div>

        {iosNeedHomeScreen && !supported && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-left text-[11px] leading-relaxed text-amber-950">
            <b>Trên iPhone:</b> bấm nút <b>Chia sẻ (↑)</b> → chọn <b>Thêm vào MH chính</b>, sau đó mở ứng dụng OrderQR từ màn hình chính để bật thông báo đẩy.
          </div>
        )}

        {denied && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-left text-[11px] leading-relaxed text-rose-800">
            Quyền thông báo đang bị chặn. Vui lòng vào <b>Cài đặt trình duyệt / điện thoại → OrderQR → Thông báo → Cho phép</b> rồi bấm <b>Kiểm tra lại</b>.
          </div>
        )}

        {error && !denied && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11px] font-semibold text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-2">
          {supported ? (
            denied ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleRecheck}
                className="w-full h-12 rounded-2xl bg-amber-400 text-sm font-black text-slate-950 hover:bg-amber-300 disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
                <span>Đã bật — Kiểm tra lại</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEnable()}
                className="w-full h-12 rounded-2xl bg-amber-400 text-sm font-black text-slate-950 hover:bg-amber-300 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2 shadow-sm"
              >
                {busy ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Đang thiết lập thông báo...</span>
                  </>
                ) : (
                  <>
                    <BellRing className="h-4 w-4" />
                    <span>Bật thông báo ngay</span>
                  </>
                )}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onConfigured}
              className="w-full h-12 rounded-2xl bg-slate-900 text-sm font-black text-white hover:bg-slate-800 cursor-pointer"
            >
              Đã hiểu — Tiếp tục tạm
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-full h-10 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-rose-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
