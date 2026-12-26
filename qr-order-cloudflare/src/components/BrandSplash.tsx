import React, { useEffect, useState } from 'react';
import { BrandLogo } from './BrandLogo';

interface BrandSplashProps {
  storeName?: string;
}

/**
 * Splash mở app siêu nhẹ, mượt 60/120fps bằng pure CSS compositor (transform + opacity).
 * Không dùng blur nặng GPU, không chặn React/JS khi app đang khởi động.
 */
export const BrandSplash: React.FC<BrandSplashProps> = ({ storeName = 'OrderQR' }) => {
  const [mounted, setMounted] = useState(true);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setLeaving(true), 950);
    const t2 = window.setTimeout(() => setMounted(false), 1250);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  if (!mounted) return null;

  const title = storeName && storeName.trim() ? storeName.trim() : 'OrderQR';

  return (
    <div
      className={`fixed inset-0 z-[300] flex flex-col items-center justify-center bg-slate-950 select-none pointer-events-none splash-root ${
        leaving ? 'splash-leave' : ''
      }`}
    >
      <div className="relative flex items-center gap-3.5 px-6">
        <div className="relative z-10 rounded-2xl shadow-xl shadow-black/40 splash-logo">
          <BrandLogo className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl" />
        </div>

        <div className="overflow-hidden py-1">
          <div className="splash-wordmark">
            <div className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-none">
              {title === 'OrderQR Bistro' || title === 'OrderQR' ? (
                <>
                  Order<span className="text-amber-400">QR</span>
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

      <div className="relative mt-5 h-[2px] w-24 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full w-full rounded-full bg-amber-400 splash-bar" />
      </div>
    </div>
  );
};
