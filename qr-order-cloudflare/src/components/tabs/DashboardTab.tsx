import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Clock,
  Megaphone,
  Pin,
  Plus,
  ShoppingBag,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { Announcement, Order, User, Workflow } from '../../types';
import { elapsedMinutes, formatDateTime, formatVnd, getUserRoleLabel } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';
import { apiRequest } from '../../services/api';

interface DashboardTabProps {
  user: User;
  orders: Order[];
  workflows: Workflow[];
  announcements: Announcement[];
  onRefresh: () => void;
  onGoOrders: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  user,
  orders,
  workflows,
  announcements,
  onRefresh,
  onGoOrders,
}) => {
  const { confirm, toast } = useDialog();
  const canManage = user.permissions.manageGeneral;
  const [newAnnOpen, setNewAnnOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [level, setLevel] = useState<'info' | 'warning' | 'promo'>('info');
  const [pinned, setPinned] = useState(false);

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = Date.now() - 7 * 86400000;
    const monthPrefix = today.slice(0, 7);

    let todayRev = 0;
    let weekRev = 0;
    let monthRev = 0;
    let openCount = 0;
    let overdueCount = 0;
    const itemMap: Record<string, { name: string; qty: number; rev: number }> = {};

    orders.forEach((o) => {
      if (o.status === 'processing') {
        openCount++;
        const wf = workflows.find((w) => w.id === o.workflowId);
        const step = wf?.steps.find((s) => s.id === o.currentStepId);
        if (step && elapsedMinutes(o.updatedAt || o.createdAt) > step.slaMinutes) {
          overdueCount++;
        }
      }
      if (o.paymentStatus === 'paid') {
        if (o.createdAt.slice(0, 10) === today) todayRev += o.total;
        if (new Date(o.createdAt).getTime() >= weekAgo) weekRev += o.total;
        if (o.createdAt.slice(0, 7) === monthPrefix) monthRev += o.total;
      }
      o.items.forEach((it) => {
        if (!itemMap[it.name]) itemMap[it.name] = { name: it.name, qty: 0, rev: 0 };
        itemMap[it.name].qty += it.quantity;
        itemMap[it.name].rev += it.unitPrice * it.quantity;
      });
    });

    const topItems = Object.values(itemMap).sort((a, b) => b.qty - a.qty).slice(0, 5);
    return { totalOrders: orders.length, todayRev, weekRev, monthRev, openCount, overdueCount, topItems };
  }, [orders, workflows]);

  const maxQty = Math.max(1, ...stats.topItems.map((i) => i.qty));

  const saveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiRequest('saveAnnouncement', { title, content, level, pinned });
    if (!res.ok) {
      toast(res.error || 'Không thể đăng thông báo', 'error');
      return;
    }
    toast('Đã đăng thông báo nội bộ!', 'success');
    setTitle('');
    setContent('');
    setPinned(false);
    setNewAnnOpen(false);
    onRefresh();
  };

  const deleteAnn = async (id: string) => {
    const ok = await confirm('Xóa thông báo', 'Bạn chắc chắn muốn xóa thông báo này?', { danger: true });
    if (!ok) return;
    const res = await apiRequest('deleteAnnouncement', { id });
    if (res.ok) {
      toast('Đã xóa thông báo', 'success');
      onRefresh();
    }
  };

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Thẻ hiển thị chức vụ tài khoản — gọn kiểu app mobile */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-900 px-3.5 py-2.5 sm:px-5 sm:py-4 text-white shadow-sm">
        <div className="min-w-0">
          <div className="hidden sm:block text-xs text-slate-400">Đang đăng nhập với tài khoản</div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <h2 className="text-sm sm:text-lg font-extrabold truncate">{user.fullName}</h2>
            <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] sm:text-xs font-extrabold text-slate-950">
              {getUserRoleLabel(user)}
            </span>
          </div>
          <div className="hidden sm:block mt-0.5 text-xs text-slate-400">
            {user.department} • {user.email}
          </div>
        </div>
        <button
          onClick={onGoOrders}
          className="shrink-0 min-h-[40px] rounded-xl bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition-[background-color,transform] cursor-pointer whitespace-nowrap shadow-xs"
        >
          Mở đơn hàng
        </button>
      </div>

      {/* SLA Alert Banner */}
      {stats.overdueCount > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5 sm:p-4 text-rose-900">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5 shrink-0 text-rose-600" />
            <div className="min-w-0">
              <div className="font-bold text-xs sm:text-sm truncate">Có {stats.overdueCount} đơn quá hạn SLA!</div>
              <div className="hidden sm:block text-xs text-rose-700">Vui lòng kiểm tra ngay để tránh chậm món cho khách.</div>
            </div>
          </div>
          <button
            onClick={onGoOrders}
            className="shrink-0 rounded-xl bg-rose-600 px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
          >
            Xem ngay
          </button>
        </div>
      )}

      {/* KPI Grid — 2x2 cực gọn trên mobile (thấy trọn 4 chỉ số ngay màn hình đầu) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
        {[
          { label: 'Tổng đơn', value: String(stats.totalOrders), sub: `${stats.openCount} đang mở`, icon: ShoppingBag, color: 'text-slate-900 bg-slate-100' },
          { label: 'Hôm nay', value: formatVnd(stats.todayRev), sub: `Tuần: ${formatVnd(stats.weekRev)}`, icon: Banknote, color: 'text-emerald-700 bg-emerald-50' },
          { label: 'Tháng này', value: formatVnd(stats.monthRev), sub: 'Đã thu tiền', icon: TrendingUp, color: 'text-amber-700 bg-amber-50' },
          { label: 'Quá SLA', value: String(stats.overdueCount), sub: 'Cảnh báo trễ', icon: Clock, color: stats.overdueCount > 0 ? 'text-rose-700 bg-rose-50' : 'text-slate-600 bg-slate-100' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-amber-300/80">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-semibold text-slate-500">{k.label}</div>
                  <div className="mt-1 text-base sm:text-2xl font-extrabold text-slate-900 truncate tabular-nums tracking-tight">{k.value}</div>
                  <div className="mt-0.5 text-[10px] sm:text-xs text-slate-400 truncate tabular-nums">{k.sub}</div>
                </div>
                <div className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl ${k.color}`}>
                  <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main 2-col section */}
      <div className="grid grid-cols-1 gap-3 sm:gap-5 lg:grid-cols-2">
        {/* Top selling items chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs">
          <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 mb-3">Top món bán chạy nhất</h2>
          {stats.topItems.length === 0 ? (
            <p className="text-xs sm:text-sm text-slate-400">Chưa có dữ liệu đơn hàng.</p>
          ) : (
            <div className="space-y-2.5 sm:space-y-3.5">
              {stats.topItems.map((item) => (
                <div key={item.name}>
                  <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1">
                    <span className="font-semibold text-slate-800 truncate pr-2">{item.name}</span>
                    <span className="shrink-0 text-slate-500 tabular-nums">
                      <b>{item.qty}</b> • {formatVnd(item.rev)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full origin-left rounded-full bg-gradient-to-r from-amber-500 to-amber-600 transition-[width] duration-300"
                      style={{ width: `${(item.qty / maxQty) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Announcements board */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <Megaphone className="h-4 w-4 text-amber-600" />
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">Thông báo nội bộ</h2>
            </div>
            {canManage && (
              <button
                onClick={() => setNewAnnOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Đăng tin
              </button>
            )}
          </div>

          {newAnnOpen && (
            <form onSubmit={saveAnnouncement} className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tiêu đề thông báo..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
              />
              <textarea
                required
                rows={2}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Nội dung ca làm, món hết, khuyến mãi..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value as any)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="info">Thông tin</option>
                    <option value="warning">Cảnh báo / Hết món</option>
                    <option value="promo">Khuyến mãi</option>
                  </select>
                  <label className="flex items-center gap-1 text-xs text-slate-600">
                    <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                    Ghim
                  </label>
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Lưu
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3 max-h-72 overflow-y-auto thin-scroll pr-1">
            {[...announcements]
              .sort((a, b) => Number(b.pinned) - Number(a.pinned))
              .map((ann) => (
                <div
                  key={ann.id}
                  className={`rounded-xl border p-3.5 text-xs ${
                    ann.level === 'warning'
                      ? 'border-amber-200 bg-amber-50'
                      : ann.level === 'promo'
                      ? 'border-emerald-200 bg-emerald-50'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      {ann.pinned && <Pin className="h-3.5 w-3.5 text-amber-600" />}
                      {ann.title}
                    </div>
                    {canManage && (
                      <button onClick={() => deleteAnn(ann.id)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-slate-600 leading-relaxed">{ann.content}</p>
                  <div className="mt-2 text-[10px] text-slate-400">
                    {ann.authorName} • {formatDateTime(ann.createdAt)}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
