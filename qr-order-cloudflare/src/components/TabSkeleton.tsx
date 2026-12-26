import React from 'react';
import type { AppTab } from '../types';

/**
 * Shimmer skeleton đồng bộ theo từng tab trong trang Quản trị & Nhân viên
 * giúp người dùng thấy phản hồi mượt ngay khi chuyển tab hoặc tải lần đầu.
 */
export const TabSkeleton: React.FC<{ tab: AppTab }> = ({ tab }) => {
  if (tab === 'dashboard') {
    return (
      <div className="space-y-6">
        <div className="shimmer-box h-20 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
              <div className="shimmer-box h-3 w-24 rounded" />
              <div className="shimmer-box h-7 w-32 rounded-lg" />
              <div className="shimmer-box h-3 w-20 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="shimmer-box h-5 w-44 rounded" />
              {[1, 2, 3, 4].map((r) => (
                <div key={r} className="shimmer-box h-8 w-full rounded-xl" />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'tables') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="shimmer-box h-7 w-24 rounded-full" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex justify-between">
                <div className="shimmer-box h-3 w-10 rounded" />
                <div className="shimmer-box h-4 w-16 rounded-full" />
              </div>
              <div className="shimmer-box h-5 w-20 rounded" />
              <div className="shimmer-box h-3 w-24 rounded" />
              <div className="shimmer-box h-10 w-full rounded-lg" />
              <div className="shimmer-box h-7 w-full rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'menu') {
    return (
      <div className="space-y-5">
        <div className="flex gap-2 overflow-hidden">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="shimmer-box h-9 w-24 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="shimmer-box h-40 w-full" />
              <div className="p-4 space-y-2">
                <div className="shimmer-box h-3 w-16 rounded" />
                <div className="shimmer-box h-5 w-3/4 rounded" />
                <div className="shimmer-box h-3 w-full rounded" />
                <div className="pt-2 flex justify-between">
                  <div className="shimmer-box h-5 w-20 rounded" />
                  <div className="shimmer-box h-7 w-16 rounded-lg" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'orders') {
    return (
      <div className="space-y-4">
        <div className="flex gap-2 overflow-hidden">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="shimmer-box h-9 w-28 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex justify-between">
                <div className="shimmer-box h-5 w-36 rounded" />
                <div className="shimmer-box h-5 w-24 rounded" />
              </div>
              <div className="shimmer-box h-6 w-3/4 rounded-lg" />
              <div className="shimmer-box h-4 w-full rounded" />
              <div className="shimmer-box h-4 w-2/3 rounded" />
              <div className="pt-2 flex justify-between">
                <div className="shimmer-box h-8 w-28 rounded-xl" />
                <div className="shimmer-box h-8 w-32 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="shimmer-box h-10 w-64 rounded-xl" />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="shimmer-box h-12 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
};
