import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BrandLogo } from './BrandLogo';

interface BrandSplashProps {
  storeName?: string;
}

/**
 * Splash mở app siêu ngắn (~1.2s): Logo xuất hiện → chữ "OrderQR" bật ra từ trong logo → mở mượt vào app.
 * Chạy song song phía trên giao diện (không chặn tải dữ liệu).
 */
export const BrandSplash: React.FC<BrandSplashProps> = ({ storeName = 'OrderQR' }) => {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 1150);
    return () => window.clearTimeout(timer);
  }, []);

  const title = storeName && storeName.trim() ? storeName.trim() : 'OrderQR';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="brand-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.035 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-950 select-none pointer-events-none"
        >
          {/* Ánh sáng amber dịu sau logo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 0.28, scale: 1.15 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute h-52 w-52 rounded-full bg-amber-400 blur-3xl"
          />

          <div className="relative flex items-center gap-3.5 px-6">
            {/* Logo bật lên trước */}
            <motion.div
              initial={{ scale: 0.68, opacity: 0, x: 0 }}
              animate={{ scale: 1, opacity: 1, x: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.85 }}
              className="relative z-10 rounded-2xl shadow-2xl shadow-amber-500/15"
            >
              <BrandLogo className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl" />
            </motion.div>

            {/* Chữ nhảy ra từ bên trong/sau logo */}
            <div className="overflow-hidden py-1">
              <motion.div
                initial={{ x: -34, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ delay: 0.24, duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-none">
                  {title === 'OrderQR Bistro' ? (
                    <>
                      Order<span className="text-amber-400">QR</span>
                    </>
                  ) : (
                    title
                  )}
                </div>
                <motion.div
                  initial={{ y: 8, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.42, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  className="mt-1.5 text-[11px] font-semibold tracking-wide text-slate-400"
                >
                  Gọi món nhanh bằng mã QR
                </motion.div>
              </motion.div>
            </div>
          </div>

          {/* Thanh nhấn vàng chạy mảnh bên dưới */}
          <div className="relative mt-6 h-[2.5px] w-28 overflow-hidden rounded-full bg-slate-800">
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: '0%' }}
              transition={{ delay: 0.22, duration: 0.82, ease: [0.22, 1, 0.36, 1] }}
              className="h-full w-full rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
