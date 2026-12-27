import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Search } from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { AuditLog } from '../../types';
import { exportAuditLogsExcel } from '../../utils/excel';
import { formatDateTime } from '../../utils/format';

interface AuditTabProps {
  logs: AuditLog[];
}

const PAGE_SIZE = 10;

export const AuditTab: React.FC<AuditTabProps> = ({ logs }) => {
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('all');
  const [items, setItems] = useState<AuditLog[]>(() => logs.slice(0, PAGE_SIZE));
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(logs.length >= PAGE_SIZE);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    setItems((prev) => {
      const seen = new Map<string, AuditLog>();
      for (const l of logs) seen.set(l.id, l);
      for (const l of prev) {
        if (!seen.has(l.id)) seen.set(l.id, l);
      }
      const merged = Array.from(seen.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      return merged.slice(0, Math.max(PAGE_SIZE, prev.length));
    });
    if (logs.length < PAGE_SIZE) setHasMore(false);
  }, [logs]);

  const handleLoadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    const res = await apiRequest<{ auditLogs?: AuditLog[]; total?: number; hasMore?: boolean }>(
      'loadAuditLogs',
      { limit: PAGE_SIZE, offset: items.length }
    );
    setLoadingMore(false);
    if (!res.ok || !Array.isArray(res.auditLogs)) return;
    const more = res.auditLogs;
    setItems((prev) => {
      const existing = new Set(prev.map((x) => x.id));
      return [...prev, ...more.filter((x) => !existing.has(x.id))];
    });
    if (typeof res.total === 'number') setTotal(res.total);
    setHasMore(Boolean(res.hasMore));
  };

  const eventTypes = useMemo(() => ['all', ...Array.from(new Set(items.map((l) => l.eventType)))], [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((l) => {
      if (eventFilter !== 'all' && l.eventType !== eventFilter) return false;
      if (!q) return true;
      return (
        l.summary.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.targetId.toLowerCase().includes(q)
      );
    });
  }, [items, search, eventFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, nhân viên, nội dung..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
          >
            {eventTypes.map((t) => (
              <option key={t} value={t}>
                {t === 'all' ? 'Tất cả sự kiện' : t}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={() => exportAuditLogsExcel(filtered)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" /> Xuất Excel ({filtered.length})
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Thời gian</th>
                <th className="px-4 py-3 font-semibold">Người thực hiện</th>
                <th className="px-4 py-3 font-semibold">Sự kiện</th>
                <th className="px-4 py-3 font-semibold">Nội dung chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">{formatDateTime(l.timestamp)}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{l.actorName}</div>
                    <div className="text-[11px] text-slate-400">{l.actorEmail}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                      {l.eventType}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{l.summary}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Không có bản ghi nhật ký phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col items-center gap-1.5 pt-1">
        <span className="text-[11px] font-medium text-slate-500">
          Đang hiển thị {items.length}{total !== null ? ` / ${total}` : ''} nhật ký gần nhất
        </span>
        {hasMore && (
          <button
            type="button"
            onClick={() => void handleLoadMore()}
            disabled={loadingMore}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition cursor-pointer shadow-xs"
          >
            <ChevronDown className="h-4 w-4" />
            {loadingMore ? 'Đang tải thêm...' : 'Tải thêm 10 nhật ký'}
          </button>
        )}
      </div>
    </div>
  );
};
