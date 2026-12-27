import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Clock,
  CreditCard,
  Minus,
  Pencil,
  Plus,
  Printer,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { MenuItem, Order, OrderItem, StoreSettings, User, Workflow } from '../../types';
import { buildVietQrUrl, canPerformStep, elapsedMinutes, formatDateTime, formatNumberInput, formatVnd, getActiveWorkflowSteps, isLeanWorkflow, parseNumberInput } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';
import { PrintBillModal } from '../PrintBillModal';
import type { PrintDocType, PrintReceiptPayload } from '../../utils/printReceipt';

interface OrdersTabProps {
  user: User;
  orders: Order[];
  menu: MenuItem[];
  workflows: Workflow[];
  settings?: StoreSettings | null;
  onRefresh: () => void;
  onOrderUpdated?: (order: Order) => void;
  onOrdersBulkUpdate?: (updater: (prev: Order[]) => Order[]) => void;
}

export const OrdersTab: React.FC<OrdersTabProps> = ({
  user,
  orders,
  menu,
  workflows,
  settings,
  onRefresh,
  onOrderUpdated,
  onOrdersBulkUpdate,
}) => {
  const { confirm, prompt, toast } = useDialog();
  const [filter, setFilter] = useState<string>('pending');
  const [openActionsId, setOpenActionsId] = useState<string | null>(null);
  const [printState, setPrintState] = useState<{
    docType: PrintDocType;
    data: Omit<PrintReceiptPayload, 'docType' | 'paperSize'>;
  } | null>(null);

  const openPrintForOrder = (order: Order, docType: PrintDocType) => {
    const qrUrl =
      settings?.bankCode && settings?.bankAccountNo
        ? buildVietQrUrl({
            bankCode: settings.bankCode,
            bankAccountNo: settings.bankAccountNo,
            bankAccountName: settings.bankAccountName,
            amount: order.total,
            memo: order.orderCode,
          })
        : '';
    setPrintState({
      docType,
      data: {
        storeName: settings?.storeName || 'OrderQR',
        titleCode: order.orderCode,
        tableName: order.tableName || 'Mang đi',
        guestName: order.guestName,
        createdAt: order.createdAt,
        note: order.note,
        items: order.items,
        subtotal: order.subtotal,
        discount: order.discount,
        total: order.total,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        vietQrUrl: qrUrl || undefined,
        printedBy: user.fullName,
      },
    });
  };

  // Edit Order Items modal
  const [editingOrder, setEditingOrder] = useState<{
    order: Order;
    items: OrderItem[];
    discount: number;
    note: string;
    addMenuId: string;
  } | null>(null);

  // Payment Checkout modal
  const [payingOrder, setPayingOrder] = useState<Order | null>(null);

  const activeSteps = useMemo(() => getActiveWorkflowSteps(workflows), [workflows]);
  const approvalStepId = activeSteps[0]?.id || (isLeanWorkflow(workflows) ? 'kitchen' : 'receive');

  const filterTabs = useMemo(() => {
    const pendingCnt = orders.filter((o) => o.status === 'processing' && o.currentStepId === approvalStepId).length;
    const approvedCnt = orders.filter((o) => o.status === 'processing' && o.currentStepId !== approvalStepId).length;
    const tabs = [
      { id: 'pending', label: `Chờ duyệt (${pendingCnt})` },
      { id: 'approved', label: `Đã duyệt (${approvedCnt})` },
    ];
    activeSteps.slice(1).forEach((st) => {
      const cnt = orders.filter((o) => o.status === 'processing' && o.currentStepId === st.id).length;
      tabs.push({ id: `step:${st.id}`, label: `${st.name} (${cnt})` });
    });
    const completedCnt = orders.filter((o) => o.status === 'completed').length;
    const cancelledCnt = orders.filter((o) => o.status === 'cancelled').length;
    tabs.push({ id: 'completed', label: `Hoàn tất (${completedCnt})` });
    if (cancelledCnt > 0) tabs.push({ id: 'cancelled', label: `Đã hủy (${cancelledCnt})` });
    tabs.push({ id: 'all', label: `Tất cả (${orders.length})` });
    return tabs;
  }, [orders, activeSteps, approvalStepId]);

  const filtered = useMemo(() => {
    // FIFO: Đơn đầu tiên luôn #1 ở trên đầu, đơn thứ 2 ở #2, đơn thứ 3 ở #3...
    const list = [...orders].sort((a, b) => {
      const aTime = new Date(a.createdAt || 0).getTime();
      const bTime = new Date(b.createdAt || 0).getTime();
      return aTime - bTime;
    });
    if (filter === 'pending') {
      return list.filter((o) => o.status === 'processing' && o.currentStepId === approvalStepId);
    }
    if (filter === 'approved') {
      return list.filter((o) => o.status === 'processing' && o.currentStepId !== approvalStepId);
    }
    if (filter === 'completed') return list.filter((o) => o.status === 'completed');
    if (filter === 'cancelled') return list.filter((o) => o.status === 'cancelled');
    if (filter.startsWith('step:')) {
      const stepId = filter.slice(5);
      return list.filter((o) => o.status === 'processing' && o.currentStepId === stepId);
    }
    return list;
  }, [orders, filter, approvalStepId]);

  const handleAdvance = async (order: Order, nextStepName: string) => {
    const itemPreview = order.items.map((it) => `• ${it.quantity}x ${it.name}`).join('\n');
    const isToKitchen = nextStepName.toLowerCase().includes('bếp') || nextStepName.toLowerCase().includes('pha chế');
    const ok = await confirm(
      isToKitchen
        ? `Chắc chắn chuyển xuống ${nextStepName}?`
        : `Xác nhận chuyển bước: ${nextStepName}`,
      `Đơn: ${order.orderCode} (${order.tableName})\nTổng tiền: ${formatVnd(order.total)}\n\nDanh sách món:\n${itemPreview}\n\nBạn chắc chắn muốn chuyển đơn này sang "${nextStepName}"?`,
      { confirmText: isToKitchen ? 'Chuyển xuống Bếp' : 'Xác nhận chuyển', cancelText: 'Hủy' }
    );
    if (!ok) return;

    const res = await apiRequest<{ order: Order }>('advanceOrderStep', {
      orderId: order.id,
      updatedAt: order.updatedAt,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể chuyển bước', 'error');
      return;
    }
    if (res.order && onOrderUpdated) onOrderUpdated(res.order);
    toast(`Đã chuyển ${order.orderCode} sang "${nextStepName}"`, 'success');
    void onRefresh();
  };

  const handleReturn = async (order: Order) => {
    const reason = await prompt(
      `Trả lại đơn ${order.orderCode}`,
      'Bắt buộc nhập lý do trả lại bước trước để bộ phận liên quan xử lý:',
      { placeholder: 'VD: Khách đổi size ly, thiếu topping...', confirmText: 'Xác nhận trả lại' }
    );
    if (!reason || !reason.trim()) return;
    const res = await apiRequest('returnOrderStep', {
      orderId: order.id,
      reason: reason.trim(),
      updatedAt: order.updatedAt,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể trả lại bước', 'error');
      return;
    }
    toast(`Đã trả lại đơn ${order.orderCode}`, 'warning');
    onRefresh();
  };

  const handleIssue = async (order: Order) => {
    const message = await prompt(
      `Báo cáo sự cố / hết món (${order.orderCode})`,
      'Mô tả vấn đề phát sinh ngay tại bước hiện tại:',
      { placeholder: 'VD: Hết thịt bò tái, đề xuất đổi sang nạm...', confirmText: 'Gửi cảnh báo' }
    );
    if (!message || !message.trim()) return;
    const res = await apiRequest('reportOrderIssue', {
      orderId: order.id,
      type: 'out_of_stock',
      message: message.trim(),
    });
    if (!res.ok) {
      toast(res.error || 'Không thể báo cáo sự cố', 'error');
      return;
    }
    toast('Đã ghi nhận sự cố & gửi thông báo đẩy!', 'warning');
    onRefresh();
  };

  const toggleChecklist = async (order: Order, key: string, checked: boolean) => {
    const res = await apiRequest('updateOrderChecklist', { orderId: order.id, key, checked });
    if (res.ok) onRefresh();
  };

  const markPaid = async (order: Order, method: 'cash' | 'transfer') => {
    const approvalStepId = activeSteps[0]?.id || 'receive';
    if (order.status === 'processing' && order.currentStepId === approvalStepId) {
      toast('Đơn còn món chưa duyệt! Vui lòng duyệt đơn trước khi thanh toán.', 'warning');
      setPayingOrder(null);
      return;
    }
    const res = await apiRequest('updateOrderPayment', {
      orderId: order.id,
      paymentStatus: 'paid',
      paymentMethod: method,
    });
    if (!res.ok) {
      toast(res.error || 'Không có quyền thanh toán', 'error');
      return;
    }
    toast(`Đã thu tiền đơn ${order.orderCode} (${method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'})`, 'success');
    setPayingOrder(null);
    onRefresh();
  };

  /* ---- Edit Order Items ---- */
  const openEditOrder = (order: Order) => {
    setEditingOrder({
      order,
      items: order.items.map((it) => ({ ...it })),
      discount: Number(order.discount || 0),
      note: order.note || '',
      addMenuId: menu[0]?.id || '',
    });
  };

  const updateEditQty = (idx: number, delta: number) => {
    if (!editingOrder) return;
    const next = [...editingOrder.items];
    const newQty = next[idx].quantity + delta;
    if (newQty <= 0) next.splice(idx, 1);
    else next[idx] = { ...next[idx], quantity: newQty };
    setEditingOrder({ ...editingOrder, items: next });
  };

  const addDishToOrder = () => {
    if (!editingOrder || !editingOrder.addMenuId) return;
    const m = menu.find((x) => x.id === editingOrder.addMenuId);
    if (!m) return;
    const idx = editingOrder.items.findIndex((it) => it.menuItemId === m.id && !it.selectedOptions?.length);
    const next = [...editingOrder.items];
    if (idx >= 0) next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
    else next.push({ menuItemId: m.id, name: m.name, unitPrice: m.price, quantity: 1 });
    setEditingOrder({ ...editingOrder, items: next });
  };

  const saveEditOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    if (editingOrder.items.length === 0) {
      toast('Đơn hàng phải còn ít nhất 1 món.', 'warning');
      return;
    }
    const res = await apiRequest('updateOrderItems', {
      orderId: editingOrder.order.id,
      items: editingOrder.items,
      discount: editingOrder.discount,
      note: editingOrder.note,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể lưu chỉnh sửa đơn', 'error');
      return;
    }
    toast(`Đã cập nhật món đơn ${editingOrder.order.orderCode}!`, 'success');
    setEditingOrder(null);
    onRefresh();
  };

  const editSubtotal = editingOrder
    ? editingOrder.items.reduce((s, it) => s + Number(it.unitPrice) * Number(it.quantity), 0)
    : 0;
  const editTotal = Math.max(0, editSubtotal - Number(editingOrder?.discount || 0));

  const handleCancelOrder = async (order: Order) => {
    const reason = await prompt(
      `Hủy đơn ${order.orderCode} (${order.tableName})`,
      'Bắt buộc nhập lý do hủy đơn / hủy món (lưu vào nhật ký hệ thống):',
      { placeholder: 'VD: Khách đổi ý, hết nguyên liệu...', confirmText: 'Xác nhận hủy đơn' }
    );
    if (!reason || !reason.trim()) return;
    const res = await apiRequest('cancelOrder', { orderId: order.id, reason: reason.trim() });
    if (!res.ok) {
      toast(res.error || 'Không thể hủy đơn', 'error');
      return;
    }
    toast(`Đã hủy đơn ${order.orderCode}!`, 'warning');
    onRefresh();
  };

  const leanMode = useMemo(() => isLeanWorkflow(workflows), [workflows]);

  const pendingReceiveCount = useMemo(
    () => orders.filter((o) => o.status === 'processing' && o.currentStepId === approvalStepId).length,
    [orders, approvalStepId]
  );

  const handleApproveAll = async () => {
    const ok = await confirm(
      `Duyệt tất cả ${pendingReceiveCount} đơn đang chờ?`,
      leanMode
        ? 'Xác nhận đồng loạt toàn bộ đơn đang chờ tại Bếp / Pha chế.'
        : 'Chuyển đồng loạt toàn bộ đơn CHƯA DUYỆT sang bước tiếp theo (Bếp / Pha chế).',
      { confirmText: 'Duyệt tất cả ngay', cancelText: 'Xem lại' }
    );
    if (!ok) return;
    const res = await apiRequest<{ approvedCount: number }>('approveAllPendingOrders', {});
    if (!res.ok) {
      toast(res.error || 'Không thể duyệt hàng loạt', 'error');
      return;
    }
    if (onOrdersBulkUpdate) {
      const nextStepId = leanMode ? 'completed' : 'kitchen';
      const nextStatus = leanMode ? 'completed' : 'processing';
      onOrdersBulkUpdate((prev) =>
        prev.map((o) =>
          o.status === 'processing' && o.currentStepId === approvalStepId
            ? { ...o, currentStepId: nextStepId, status: nextStatus, updatedAt: new Date().toISOString() }
            : o
        )
      );
    }
    toast(`Đã xác nhận nhanh ${res.approvedCount || 0} đơn!`, 'success');
    void onRefresh();
  };

  const canEditAny =
    canPerformStep(user.permissions, 'receive') ||
    canPerformStep(user.permissions, 'kitchen') ||
    canPerformStep(user.permissions, 'payment');

  return (
    <div className="space-y-2.5 sm:space-y-5">

      {/* Filter pills đồng bộ động theo các bước ĐANG BẬT — gọn 1 dòng vuốt ngang kiểu ShopeeFood */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 thin-scroll">
          {filterTabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`shrink-0 rounded-lg sm:rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                filter === t.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {canPerformStep(user.permissions, approvalStepId) && pendingReceiveCount >= 2 && (filter === 'pending' || filter === 'all') && (
          <button
            onClick={handleApproveAll}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-extrabold text-slate-950 hover:bg-amber-300 shadow-xs cursor-pointer whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />{' '}
            {leanMode ? `Xác nhận tất cả (${pendingReceiveCount})` : `Duyệt tất cả (${pendingReceiveCount})`}
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs sm:text-sm text-slate-500">
          Không có đơn hàng nào trong danh mục này.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-2">
          {filtered.map((order, orderIdx) => {
            const wf = workflows.find((w) => w.id === order.workflowId) || workflows[0];
            const steps = (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
            const curIdx = steps.findIndex((s) => s.id === order.currentStepId);
            const curStep = curIdx >= 0 ? steps[curIdx] : null;
            const nextStep = curIdx >= 0 && curIdx < steps.length - 1 ? steps[curIdx + 1] : null;
            const elapsed = elapsedMinutes(order.createdAt);
            const isOverdue = order.status === 'processing' && curStep && elapsed > curStep.slaMinutes;
            const canAct = order.status === 'processing' && canPerformStep(user.permissions, order.currentStepId);
            const canPay = canPerformStep(user.permissions, 'payment');
            const isUnapproved = order.status === 'processing' && order.currentStepId === approvalStepId;
            const isAtKitchen = order.status === 'processing' && !isUnapproved && order.currentStepId === 'kitchen';
            const isAtServe = order.status === 'processing' && !isUnapproved && order.currentStepId === 'serve';
            const isReadyToPay =
              order.status !== 'cancelled' &&
              order.paymentStatus !== 'paid' &&
              (order.status === 'completed' || order.currentStepId === 'payment' || order.currentStepId === 'completed');
            const actionsOpen = openActionsId === order.id;

            const accentClass =
              order.status === 'cancelled'
                ? 'border-slate-200 bg-slate-50/70 opacity-75'
                : isOverdue
                  ? 'border-rose-300 bg-white ring-1 ring-rose-100'
                  : isUnapproved
                    ? 'border-amber-300 bg-white ring-1 ring-amber-100/80'
                    : 'border-slate-200/90 bg-white';

            const statusBadge =
              order.status === 'cancelled' ? (
                <span className="rounded-full border border-rose-200/80 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 whitespace-nowrap">
                  Đã hủy
                </span>
              ) : isUnapproved ? (
                <span className="rounded-full border border-rose-200/80 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 whitespace-nowrap">
                  Chờ duyệt
                </span>
              ) : isAtKitchen ? (
                <span className="rounded-full border border-orange-200/80 bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 whitespace-nowrap">
                  Bếp đang làm
                </span>
              ) : isAtServe ? (
                <span className="rounded-full border border-sky-200/80 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 whitespace-nowrap">
                  Chờ phục vụ
                </span>
              ) : order.paymentStatus === 'paid' ? (
                <span className="rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                  Đã thu ({order.paymentMethod === 'transfer' ? 'CK' : 'TM'})
                </span>
              ) : isReadyToPay ? (
                <span className="rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                  Chờ thu tiền
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                  {curStep?.name || 'Đã duyệt'}
                </span>
              );

            const totalQty = order.items.reduce((s, it) => s + Number(it.quantity || 0), 0);

            return (
              <div
                key={order.id}
                className={`rounded-2xl border p-4 sm:p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition ${accentClass}`}
              >
                {/* Header thanh thoát: Thứ tự (#1, #2...) • Bàn • Trạng thái */}
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        title="Thứ tự gửi đơn"
                        className={`inline-flex h-5 min-w-[24px] items-center justify-center rounded-md px-1.5 text-[11px] font-extrabold whitespace-nowrap ${
                          isUnapproved
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{orderIdx + 1}
                      </span>
                      <span className="text-[15px] sm:text-base font-extrabold text-slate-900 whitespace-nowrap">
                        {order.tableName}
                      </span>
                      {statusBadge}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-600">{order.orderCode}</span>
                      <span>• {order.guestName}</span>
                      <span className="whitespace-nowrap">• {formatDateTime(order.createdAt)}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-amber-700 whitespace-nowrap">
                      {formatVnd(order.total)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {totalQty} món
                      {order.status === 'processing' && (
                        <span className={`ml-1.5 font-semibold ${isOverdue ? 'text-rose-600' : 'text-slate-400'}`}>
                          • <Clock className="inline h-3 w-3 -mt-0.5" /> {elapsed}p
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Stepper gọn nhẹ */}
                <div className="mt-2.5 flex items-center gap-1 overflow-x-auto pb-0.5 thin-scroll">
                  {steps.map((s, idx) => {
                    const done = order.status === 'completed' || (curIdx > -1 && idx < curIdx);
                    const active = order.status === 'processing' && idx === curIdx;
                    return (
                      <React.Fragment key={s.id}>
                        <div
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold ${
                            done
                              ? 'bg-emerald-50 text-emerald-700'
                              : active
                              ? 'bg-amber-100 text-amber-900 font-bold'
                              : 'bg-slate-100/80 text-slate-400'
                          }`}
                        >
                          {done && <CheckCircle2 className="inline h-3 w-3 mr-0.5 -mt-0.5" />}
                          {s.name}
                        </div>
                        {idx < steps.length - 1 && <span className="text-slate-300 text-[10px]">›</span>}
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Danh sách món — thoáng, sạch, dễ đọc tên món */}
                <div className="mt-2.5 divide-y divide-slate-100">
                  {order.items.map((it, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 py-2 first:pt-1 last:pb-1">
                      <span className="inline-flex h-6 min-w-[28px] shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-extrabold text-slate-900 mt-0.5">
                        {it.quantity}×
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm sm:text-[15px] font-bold text-slate-900 leading-snug">
                          {it.name}
                        </div>
                        {it.selectedOptions?.length ? (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {it.selectedOptions.join(' • ')}
                          </div>
                        ) : null}
                        {it.note && (
                          <div className="mt-0.5 text-[11px] font-medium text-amber-800">
                            Ghi chú: {it.note}
                          </div>
                        )}
                      </div>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-500 shrink-0 whitespace-nowrap pt-0.5">
                        {formatVnd(it.unitPrice * it.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                {order.note && (
                  <div className="mt-2 rounded-xl bg-amber-50/80 px-3 py-1.5 text-xs text-amber-900">
                    <b>Ghi chú đơn:</b> {order.note}
                  </div>
                )}

                {/* Checklist for current step */}
                {order.status === 'processing' && curStep && curStep.checklist?.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Checklist "{curStep.name}"
                    </div>
                    {curStep.checklist.map((label, cIdx) => {
                      const key = `${curStep.id}:${cIdx}`;
                      const checked = !!order.checklist?.[key];
                      return (
                        <button
                          key={key}
                          disabled={!canAct}
                          onClick={() => toggleChecklist(order, key, !checked)}
                          className="flex items-center gap-2 text-xs text-slate-700 hover:text-slate-950 disabled:opacity-60 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                          <span className={checked ? 'line-through text-slate-400' : ''}>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Issues */}
                {order.issues?.length > 0 && (
                  <div className="mt-2.5 space-y-1">
                    {order.issues.map((iss) => (
                      <div key={iss.id} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-800 flex items-start gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>
                          <b>{iss.by}:</b> {iss.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Thanh hành động siêu gọn: 1 nút gom "Chỉnh sửa" + CHỈ ĐỂ LẠI 1 nút chính (Duyệt / Bếp xác nhận / Tính tiền) */}
                <div className="mt-3.5 pt-3 border-t border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setOpenActionsId(actionsOpen ? null : order.id)}
                      className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        actionsOpen
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Chỉnh sửa
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${actionsOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {order.status === 'processing' && canAct ? (
                      <button
                        onClick={() => handleAdvance(order, nextStep ? nextStep.name : 'Hoàn tất')}
                        className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white shadow-xs transition cursor-pointer ${
                          isUnapproved
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : isAtKitchen
                              ? 'bg-orange-600 hover:bg-orange-700'
                              : isAtServe
                                ? 'bg-sky-600 hover:bg-sky-700'
                                : 'bg-slate-900 hover:bg-amber-600'
                        }`}
                      >
                        {isUnapproved
                          ? 'Xác nhận'
                          : isAtKitchen && nextStep
                            ? `Bếp xong: ${nextStep.name}`
                            : isAtServe && nextStep
                              ? `Đã phục vụ: ${nextStep.name}`
                              : nextStep
                                ? `Chuyển: ${nextStep.name}`
                                : 'Hoàn tất đơn'}
                        {!isUnapproved && <ArrowRight className="h-3.5 w-3.5" />}
                      </button>
                    ) : isReadyToPay && canPay ? (
                      <button
                        onClick={() => setPayingOrder(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
                      >
                        <Banknote className="h-4 w-4" /> Tính tiền
                      </button>
                    ) : null}
                  </div>

                  {/* Nhóm toàn bộ thao tác phụ gọn vào 1 mục mở rộng */}
                  {actionsOpen && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                      {canEditAny && order.status !== 'cancelled' && (
                        <button
                          onClick={() => {
                            setOpenActionsId(null);
                            openEditOrder(order);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Sửa / Hủy món
                        </button>
                      )}
                      {canEditAny && order.status === 'processing' && (
                        <button
                          onClick={() => {
                            setOpenActionsId(null);
                            void handleCancelOrder(order);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Hủy đơn
                        </button>
                      )}
                      {order.status === 'processing' && canAct && curIdx > 0 && (
                        <button
                          onClick={() => {
                            setOpenActionsId(null);
                            void handleReturn(order);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" /> Trả bước
                        </button>
                      )}
                      {order.status === 'processing' && (
                        <button
                          onClick={() => {
                            setOpenActionsId(null);
                            void handleIssue(order);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" /> Báo sự cố
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setOpenActionsId(null);
                          openPrintForOrder(order, 'kitchen');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" /> Phiếu bếp
                      </button>
                      <button
                        onClick={() => {
                          setOpenActionsId(null);
                          openPrintForOrder(order, 'invoice');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" /> In bill
                      </button>
                      {order.paymentStatus !== 'paid' && canPay && !isReadyToPay && (
                        <button
                          onClick={() => {
                            setOpenActionsId(null);
                            if (isUnapproved) {
                              toast('Đơn còn món chưa duyệt! Vui lòng duyệt đơn trước khi thanh toán.', 'warning');
                              return;
                            }
                            setPayingOrder(order);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                            isUnapproved
                              ? 'border-slate-200 bg-slate-100 text-slate-400'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <Banknote className="h-3.5 w-3.5" /> {isUnapproved ? 'Chờ duyệt' : 'Tính tiền'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Chỉnh sửa món trong đơn */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form
            onSubmit={saveEditOrder}
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Sửa món — {editingOrder.order.orderCode}
                </h3>
                <p className="text-xs text-slate-500">{editingOrder.order.tableName}</p>
              </div>
              <button type="button" onClick={() => setEditingOrder(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 thin-scroll pr-1">
              {editingOrder.items.map((it, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 truncate">{it.name}</div>
                    {it.selectedOptions?.length ? (
                      <div className="text-[11px] text-slate-400">{it.selectedOptions.join(', ')}</div>
                    ) : null}
                    <div className="text-xs font-semibold text-amber-700 mt-0.5">
                      {formatVnd(it.unitPrice * it.quantity)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateEditQty(idx, -1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                    >
                      {it.quantity === 1 ? <Trash2 className="h-3.5 w-3.5 text-rose-500" /> : <Minus className="h-3.5 w-3.5" />}
                    </button>
                    <span className="w-6 text-center text-sm font-bold">{it.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateEditQty(idx, 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Add dish from menu */}
              {menu.length > 0 && (
                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <select
                    value={editingOrder.addMenuId}
                    onChange={(e) => setEditingOrder({ ...editingOrder, addMenuId: e.target.value })}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    {menu.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} — {formatVnd(m.price)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addDishToOrder}
                    className="shrink-0 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    + Thêm món
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giảm giá (₫)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatNumberInput(editingOrder.discount)}
                    placeholder="0"
                    onChange={(e) => setEditingOrder({ ...editingOrder, discount: parseNumberInput(e.target.value) })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú đơn</label>
                  <input
                    value={editingOrder.note}
                    onChange={(e) => setEditingOrder({ ...editingOrder, note: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-slate-500">Tổng sau chỉnh sửa</div>
                <div className="text-lg font-extrabold text-amber-700">{formatVnd(editTotal)}</div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  Lưu đơn
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tính tiền / Chốt bill */}
      {payingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">Tính tiền đơn hàng</h3>
              <button onClick={() => setPayingOrder(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Mã đơn</span>
                <b>{payingOrder.orderCode}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bàn</span>
                <b>{payingOrder.tableName}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tạm tính</span>
                <span>{formatVnd(payingOrder.subtotal)}</span>
              </div>
              {payingOrder.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá</span>
                  <span>-{formatVnd(payingOrder.discount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-extrabold">
                <span>Cần thu</span>
                <span className="text-amber-700">{formatVnd(payingOrder.total)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => markPaid(payingOrder, 'cash')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Banknote className="h-4 w-4" /> Tiền mặt
              </button>
              <button
                onClick={() => markPaid(payingOrder, 'transfer')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 py-3 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
              >
                <CreditCard className="h-4 w-4" /> Chuyển khoản
              </button>
            </div>
            <button
              onClick={() => openPrintForOrder(payingOrder, 'invoice')}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Printer className="h-4 w-4" /> In hóa đơn trước khi thu
            </button>
          </div>
        </div>
      )}

      <PrintBillModal
        open={Boolean(printState)}
        onClose={() => setPrintState(null)}
        defaultDocType={printState?.docType || 'invoice'}
        data={printState?.data || null}
      />
    </div>
  );
};
