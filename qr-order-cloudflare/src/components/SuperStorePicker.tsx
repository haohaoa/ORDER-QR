import React, { useEffect, useState } from 'react';
import { RefreshCw, Store } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { StoreItem } from '../types';
import { formatNumber } from '../utils/format';
import { BrandLoader } from './BrandSplash';

interface SuperStorePickerProps {
  onSelectStore: (store: StoreItem) => void;
}

/**
 * Màn hình chọn quán dùng chung cho Super Admin trên mọi trang nghiệp vụ
 * (chưa chọn quán -> hiện danh sách quán trước, chọn xong mới mở đúng dữ liệu quán đó).
 */
export const SuperStorePicker: React.FC<SuperStorePickerProps> = ({ onSelectStore }) => {
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadStores = async () => {
    setLoading(true);
    const res = await apiRequest<{ stores?: StoreItem[] }>('listStores');
    setLoading(false);
    if (res.ok && res.stores) setStores(res.stores);
  };

  useEffect(() => {
    void loadStores();
  }, []);

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">Chọn quán để quản lý</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chọn 1 quán bên dưới để xem &amp; thao tác đúng dữ liệu (bàn, đơn, thực đơn, nhân viên) của quán đó.
          </p>
        </div>
        <button
          onClick={() => void loadStores()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-amber-600' : ''}`} />
          Tải lại
        </button>
      </div>

      {loading && stores.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10">
          <BrandLoader size="md" label="Đang tải danh sách quán..." />
        </div>
      ) : stores.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
          Chưa có quán nào. Vào mục <b>Quản lý Quán</b> để tạo quán đầu tiên.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {stores.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectStore(st)}
              className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-amber-400 hover:ring-2 hover:ring-amber-100 transition cursor-pointer space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
                    <Store className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-slate-900">{st.name}</div>
                    <div className="truncate text-[11px] text-slate-500">?store={st.slug}</div>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    st.status === 'active'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}
                >
                  {st.status === 'active' ? 'Hoạt động' : 'Đã khóa'}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                <div className="rounded-xl bg-slate-50 py-1.5">
                  <div className="font-black text-slate-900">{formatNumber(st.counts?.tables || 0)}</div>
                  <div className="text-[9px] text-slate-500">Bàn</div>
                </div>
                <div className="rounded-xl bg-slate-50 py-1.5">
                  <div className="font-black text-slate-900">{formatNumber(st.counts?.menu || 0)}</div>
                  <div className="text-[9px] text-slate-500">Món</div>
                </div>
                <div className="rounded-xl bg-slate-50 py-1.5">
                  <div className="font-black text-slate-900">{formatNumber(st.counts?.orders || 0)}</div>
                  <div className="text-[9px] text-slate-500">Đơn</div>
                </div>
                <div className="rounded-xl bg-slate-50 py-1.5">
                  <div className="font-black text-slate-900">{formatNumber(st.counts?.users || 0)}</div>
                  <div className="text-[9px] text-slate-500">NV</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
