import React, { useEffect, useState } from 'react';
import { BrandLogo } from './BrandLogo';

interface BrandLoaderProps {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Hiệu ứng loading đồng nhất dùng trực tiếp <BrandLogo />.
 * Sau này chỉ cần đổi logo trong BrandLogo.tsx là mọi màn hình loading & splash tự cập nhật theo.
 */
export const BrandLoader: React.FC<BrandLoaderProps> = ({ label, size = 'md' }) => {
  const boxCls =
    size === 'sm' ? 'h-12 w-12' : size === 'lg' ? 'h-20 w-20' : 'h-16 w-16';
  const logoCls =
    size === 'sm'
      ? 'h-8 w-8 rounded-xl'
      : size === 'lg'
        ? 'h-14 w-14 rounded-2xl'
        : 'h-11 w-11 rounded-2xl';

  return (
    <div className="flex flex-col items-center justify-center gap-2.5 select-none">
      <div className={`relative flex items-center justify-center ${boxCls}`}>
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-[22px] border-2 border-amber-400/25 border-t-amber-500 brand-loader-ring"
        />
        <div className="relative z-10 shadow-md shadow-slate-900/15 rounded-2xl brand-loader-logo">
          <BrandLogo className={logoCls} />
        </div>
      </div>
      {label && (
        <span className="text-xs font-semibold text-slate-500 tracking-tight">{label}</span>
      )}
    </div>
  );
};

interface BrandLoadingOverlayProps {
  visible: boolean;
  label?: string;
}

/**
 * Overlay loading toàn màn hình dùng chung 1 hiệu ứng duy nhất với màn hình mở app.
 */
export const BrandLoadingOverlay: React.FC<BrandLoadingOverlayProps> = ({
  visible,
  label = 'Đang xử lý...',
}) => {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[250] flex items-center justify-center bg-white/85 backdrop-blur-sm select-none"
    >
      <div className="flex flex-col items-center gap-3">
        <BrandLoader size="lg" label={label} />
        <div className="h-[2.5px] w-20 overflow-hidden rounded-full bg-slate-200/80">
          <div className="h-full w-full rounded-full bg-amber-500 splash-bar" />
        </div>
      </div>
    </div>
  );
};

interface BrandSplashProps {
  storeName?: string;
}

/**
 * Splash mở app siêu nhẹ, mượt 60/120fps bằng pure CSS compositor (transform + opacity).
 * Đồng bộ hoàn toàn với <BrandLogo /> — đổi logo là hiệu ứng mở app tự đổi theo.
 */
export const BrandSplash: React.FC<BrandSplashProps> = ({ storeName = 'OrderQR' }) => {
  const [mounted, setMounted] = useState(true);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setLeaving(true), 900);
    const t2 = window.setTimeout(() => setMounted(false), 1200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  if (!mounted) return null;

  const title = storeName && storeName.trim() ? storeName.trim() : 'OrderQR';

  return (
    <div
      className={`fixed inset-0 z-[300] flex flex-col items-center justify-center bg-white select-none pointer-events-none splash-root ${
        leaving ? 'splash-leave' : ''
      }`}
    >
      <div className="relative flex flex-col items-center gap-3 px-6">
        <div className="splash-logo">
          <BrandLoader size="lg" />
        </div>

        <div className="overflow-hidden py-0.5 text-center">
          <div className="splash-wordmark">
            <div className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 leading-none">
              {title === 'OrderQR Bistro' || title === 'OrderQR' ? (
                <>
                  Order<span className="text-amber-500">QR</span>
                </>
              ) : (
                title
              )}
            </div>
            <div className="mt-1.5 text-[11px] font-semibold tracking-wide text-slate-400 splash-tagline">
              Gọi món nhanh bằng mã QR
            </div>
          </div>
        </div>
      </div>

      <div className="relative mt-5 h-[2.5px] w-24 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full w-full rounded-full bg-amber-500 splash-bar" />
      </div>
    </div>
  );
};
