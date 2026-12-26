import React from 'react';
import type { AppTab } from '../types';
import { BrandLoader } from './BrandSplash';

/**
 * Hiệu ứng loading dùng chung duy nhất (đồng bộ 100% với BrandLogo & BrandSplash)
 * khi chuyển tab hoặc tải dữ liệu trong trang Quản trị & Nhân viên.
 */
export const TabSkeleton: React.FC<{ tab: AppTab }> = () => {
  return (
    <div className="flex min-h-[45vh] items-center justify-center py-12">
      <BrandLoader size="lg" label="Đang tải dữ liệu..." />
    </div>
  );
};
