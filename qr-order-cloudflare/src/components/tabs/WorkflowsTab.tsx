import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  FastForward,
  Plus,
  Save,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { User, Workflow, WorkflowStep } from '../../types';
import { exportWorkflowsExcel, importWorkflowsExcel } from '../../utils/excel';
import { useDialog } from '../AppDialogProvider';

interface WorkflowsTabProps {
  user: User;
  workflows: Workflow[];
  onRefresh: () => void;
}

export const WorkflowsTab: React.FC<WorkflowsTabProps> = ({ user, workflows, onRefresh }) => {
  const { confirm, toast } = useDialog();
  const canManage = user.permissions.manageGeneral;
  const [selected, setSelected] = useState<Workflow | null>(() =>
    workflows[0] ? JSON.parse(JSON.stringify(workflows[0])) : null
  );
  const [dirty, setDirty] = useState(false);

  // Đồng bộ lại state khi dữ liệu workflows mới tải từ server về (nếu chưa có chỉnh sửa chưa lưu)
  useEffect(() => {
    if (dirty || !workflows.length) return;
    if (!selected) {
      setSelected(JSON.parse(JSON.stringify(workflows[0])));
      return;
    }
    const fresh = workflows.find((w) => w.id === selected.id);
    if (fresh) {
      setSelected(JSON.parse(JSON.stringify(fresh)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflows]);

  const selectWf = (wf: Workflow) => {
    setDirty(false);
    setSelected(JSON.parse(JSON.stringify(wf)));
  };

  const activeSteps = useMemo(
    () =>
      (selected?.steps || [])
        .filter((s) => s.enabled)
        .sort((a, b) => a.order - b.order),
    [selected]
  );

  const updateStep = (idx: number, patch: Partial<WorkflowStep>) => {
    if (!selected) return;
    const steps = [...selected.steps];
    steps[idx] = { ...steps[idx], ...patch };
    setDirty(true);
    setSelected({ ...selected, steps });
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    if (!selected) return;
    const target = idx + dir;
    if (target < 0 || target >= selected.steps.length) return;
    const steps = [...selected.steps];
    const tmp = steps[idx];
    steps[idx] = steps[target];
    steps[target] = tmp;
    setSelected({ ...selected, steps: steps.map((s, i) => ({ ...s, order: i + 1 })) });
  };

  const addStep = () => {
    if (!selected) return;
    const nextOrder = selected.steps.length + 1;
    setSelected({
      ...selected,
      steps: [
        ...selected.steps,
        {
          id: `step_${Date.now().toString(36)}`,
          name: 'Bước mới',
          order: nextOrder,
          enabled: true,
          slaMinutes: 10,
          checklist: [],
        },
      ],
    });
  };

  const removeStep = (idx: number) => {
    if (!selected) return;
    const steps = selected.steps.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i + 1 }));
    setSelected({ ...selected, steps });
  };

  const applyPreset = async (mode: 'small_kitchen' | 'express') => {
    if (!selected || !canManage) return;
    const steps = selected.steps.map((s) => {
      if (mode === 'small_kitchen') {
        const keep = s.id === 'receive' || s.id === 'kitchen' || s.id === 'payment';
        return { ...s, enabled: keep };
      }
      return { ...s, enabled: s.id === 'kitchen' };
    });
    if (!steps.some((s) => s.enabled) && steps.length > 0) steps[0].enabled = true;

    const updatedWf: Workflow = { ...selected, steps };
    const enabledSteps = steps.filter((s) => s.enabled).sort((a, b) => a.order - b.order);
    const disabledSteps = steps.filter((s) => !s.enabled);

    const ok = await confirm(
      mode === 'small_kitchen'
        ? 'Áp dụng quy trình: Quán nhỏ?'
        : 'Áp dụng quy trình: Quán tinh gọn (Thẳng xuống Bếp)?',
      `Lưu ý: Hãy cân nhắc kỹ trước khi chuyển đổi!\n\nCác bước ĐANG BẬT:\n${enabledSteps
        .map((s) => `• ${s.name}`)
        .join('\n')}${
        disabledSteps.length
          ? `\n\nCác bước SẼ TẮT & ẨN TOÀN HỆ THỐNG:\n${disabledSteps.map((s) => `• ${s.name}`).join('\n')}`
          : ''
      }\n\n⚠️ Nhân viên không có quyền ở bước đang bật sẽ NGỪNG nhận thông báo/chuông báo đơn cho đến khi Chủ quán chuyển quyền.\n\nÁp dụng & LƯU NGAY cho toàn hệ thống (cả Tại bàn & Mang đi)?`,
      { danger: mode === 'express', confirmText: 'Áp dụng & Lưu ngay', cancelText: 'Hủy' }
    );
    if (!ok) return;

    const res = await apiRequest('saveWorkflow', updatedWf);
    if (!res.ok) {
      toast(res.error || 'Không thể lưu quy trình', 'error');
      return;
    }

    // Đồng bộ luôn cả các quy trình còn lại (VD: Mang đi) để không bị lệch luồng đơn QR
    for (const other of workflows) {
      if (other.id === updatedWf.id) continue;
      const otherSteps = (other.steps || []).map((os) => ({
        ...os,
        enabled: mode === 'small_kitchen'
          ? os.id === 'receive' || os.id === 'kitchen' || os.id === 'payment'
          : os.id === 'kitchen',
      }));
      if (otherSteps.some((s) => s.enabled)) {
        await apiRequest('saveWorkflow', { ...other, steps: otherSteps });
      }
    }

    setDirty(false);
    setSelected(updatedWf);
    toast(
      `Đã áp dụng "${mode === 'small_kitchen' ? 'Quán nhỏ' : 'Quán tinh gọn'}" cho TOÀN BỘ hệ thống!`,
      'success'
    );
    onRefresh();
  };

  const saveWorkflow = async () => {
    if (!selected) return;
    const enabledSteps = selected.steps
      .filter((s) => s.enabled)
      .sort((a, b) => a.order - b.order);
    if (enabledSteps.length === 0) {
      toast('Cần bật ít nhất 1 bước xử lý trong quy trình.', 'warning');
      return;
    }

    const disabledSteps = selected.steps.filter((s) => !s.enabled);
    const enabledText = enabledSteps.map((s) => `• ${s.name}`).join('\n');
    const disabledText =
      disabledSteps.length > 0
        ? `\n\nCác bước SẼ BỊ ẨN trên toàn hệ thống (không thể chọn khi tạo/phân quyền tài khoản nhân viên):\n${disabledSteps
            .map((s) => `• ${s.name}`)
            .join('\n')}`
        : '';

    const ok = await confirm(
      'Xác nhận thay đổi quy trình toàn hệ thống',
      `Lưu ý: Hãy cân nhắc kỹ trước khi chuyển đổi quy trình!\n\nCác bước ĐANG BẬT:\n${enabledText}${disabledText}\n\n⚠️ Các tài khoản nhân viên KHÔNG có quyền ở các bước đang bật sẽ NGỪNG nhận thông báo/chuông báo đơn và phải được Chủ quán chuyển quyền (VD: sang Bếp / Pha chế) mới nhận & duyệt món được.\n\nBạn chắc chắn muốn áp dụng ngay?`,
      { danger: disabledSteps.length > 0, confirmText: 'Áp dụng quy trình', cancelText: 'Xem lại' }
    );
    if (!ok) return;

    const res = await apiRequest('saveWorkflow', selected);
    if (!res.ok) {
      toast(res.error || 'Không thể lưu quy trình', 'error');
      return;
    }
    setDirty(false);
    const first = enabledSteps[0];
    toast(
      `Đã áp dụng quy trình! Đơn QR mới vào thẳng "${first.name}". Phân quyền tài khoản đã đồng bộ theo ${enabledSteps.length} bước này.`,
      'success'
    );
    onRefresh();
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await importWorkflowsExcel(file);
      for (const wf of imported) {
        await apiRequest('saveWorkflow', wf);
      }
      toast(`Đã nhập ${imported.length} quy trình từ Excel!`, 'success');
      onRefresh();
    } catch (err: any) {
      toast(err.message || 'Lỗi đọc file Excel', 'error');
    }
  };

  const firstActiveStep = activeSteps[0];

  return (
    <div className="space-y-5">
      {/* Workflow selector + Excel import/export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {workflows.map((wf) => (
            <button
              key={wf.id}
              onClick={() => selectWf(wf)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                selected?.id === wf.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {wf.name} ({wf.orderType === 'takeaway' ? 'Mang đi' : 'Tại bàn'})
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => exportWorkflowsExcel(workflows)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Xuất Excel
          </button>
          {canManage && (
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Nhập Excel
              <input type="file" accept=".xlsx" onChange={handleImport} className="hidden" />
            </label>
          )}
        </div>
      </div>

      {selected && (
        <div className="space-y-3 sm:space-y-5">
          {/* Quick Mode Presets: trên mobile xếp 2 cột gọn cho Quán nhỏ & Quán tinh gọn, ẩn thẻ bị khóa */}
          {canManage && (
            <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3">
              <div className="hidden md:block text-left rounded-2xl border border-dashed border-slate-300 bg-slate-100 p-4 opacity-60 cursor-not-allowed">
                <div className="flex items-center justify-between gap-2 text-sm font-extrabold text-slate-500">
                  <span className="inline-flex items-center gap-2">
                    <Users className="h-4 w-4" /> Quán đầy đủ
                  </span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    Đã khóa
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Tạm khóa theo cấu hình hệ thống. Chỉ áp dụng <b>Quán nhỏ</b> và <b>Quán tinh gọn</b>.
                </p>
              </div>

              <button
                type="button"
                onClick={() => applyPreset('small_kitchen')}
                className="text-left rounded-xl sm:rounded-2xl border border-amber-300 bg-amber-50/70 p-3 sm:p-4 hover:bg-amber-50 transition cursor-pointer shadow-xs"
              >
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-amber-950">
                  <Store className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-600 shrink-0" /> Quán nhỏ
                </div>
                <p className="mt-1 text-[10px] sm:text-xs text-amber-900/80 leading-snug">
                  QR → <b>NV xác nhận</b> → Bếp → Thu tiền
                </p>
              </button>

              <button
                type="button"
                onClick={() => applyPreset('express')}
                className="text-left rounded-xl sm:rounded-2xl border border-emerald-300 bg-emerald-50/60 p-3 sm:p-4 hover:bg-emerald-50 transition cursor-pointer shadow-xs"
              >
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-emerald-950">
                  <FastForward className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-600 shrink-0" /> Tinh gọn
                </div>
                <p className="mt-1 text-[10px] sm:text-xs text-emerald-900/80 leading-snug">
                  QR → <b>Thẳng vào Bếp</b> → Hoàn tất
                </p>
              </button>
            </div>
          )}

          {/* Live Flowchart Preview — vuốt ngang mượt trên mobile */}
          <div className="rounded-2xl bg-slate-900 p-3.5 sm:p-5 text-white shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-400">
                <Sparkles className="h-3.5 w-3.5" /> Luồng đơn QR thực tế
              </div>
              {firstActiveStep && (
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[10px] sm:text-[11px] font-bold text-emerald-300">
                  Vào thẳng: {firstActiveStep.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 thin-scroll">
              <div className="shrink-0 rounded-xl bg-white/10 border border-white/15 px-2.5 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-bold">
                📱 Khách QR
              </div>
              {activeSteps.map((s) => (
                <React.Fragment key={s.id}>
                  <ArrowRight className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <div className="shrink-0 rounded-xl bg-amber-400 px-2.5 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-extrabold text-slate-950 shadow">
                    {s.name}
                    <span className="ml-1 font-semibold opacity-75">({s.slaMinutes}p)</span>
                  </div>
                </React.Fragment>
              ))}
              <ArrowRight className="h-4 w-4 text-emerald-400 shrink-0" />
              <div className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-3 py-2 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Hoàn tất
              </div>
            </div>
          </div>

          {/* Step Editor */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">{selected.name}</h2>
                <p className="text-xs text-slate-500">
                  Tắt bước nào thì đơn hàng sẽ <b>tự động bỏ qua (bypass)</b> bước đó và nhảy sang bước tiếp theo đang bật.
                </p>
              </div>
              {canManage && (
                <div className="flex gap-2">
                  <button
                    onClick={addStep}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Thêm bước
                  </button>
                  <button
                    onClick={saveWorkflow}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" /> Lưu thay đổi
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {selected.steps.map((step, idx) => (
                <div
                  key={step.id}
                  className={`rounded-xl border p-4 space-y-3 transition ${
                    step.enabled
                      ? 'border-slate-200 bg-slate-50'
                      : 'border-dashed border-slate-300 bg-slate-100/60 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold ${
                        step.enabled ? 'bg-slate-900 text-amber-400' : 'bg-slate-300 text-slate-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <input
                      disabled={!canManage}
                      value={step.name}
                      onChange={(e) => updateStep(idx, { name: e.target.value })}
                      className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold"
                    />
                    {!step.enabled && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                        Đang bỏ qua (Bypass)
                      </span>
                    )}
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-slate-500">SLA (phút):</span>
                      <input
                        disabled={!canManage}
                        type="number"
                        min={1}
                        value={step.slaMinutes}
                        onChange={(e) => updateStep(idx, { slaMinutes: Number(e.target.value) })}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-semibold"
                      />
                    </div>
                    <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        disabled={!canManage}
                        type="checkbox"
                        checked={step.enabled}
                        onChange={(e) => updateStep(idx, { enabled: e.target.checked })}
                      />
                      {step.enabled ? 'Đang bật' : 'Bỏ qua'}
                    </label>
                    {canManage && (
                      <div className="flex gap-1">
                        <button
                          onClick={() => moveStep(idx, -1)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 hover:bg-slate-100 cursor-pointer"
                          title="Đưa lên trước"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => moveStep(idx, 1)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 hover:bg-slate-100 cursor-pointer"
                          title="Đưa xuống sau"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => removeStep(idx)}
                          className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Xóa bước"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                      Checklist bước con (mỗi dòng 1 mục)
                    </label>
                    <textarea
                      disabled={!canManage}
                      rows={2}
                      value={(step.checklist || []).join('\n')}
                      onChange={(e) =>
                        updateStep(idx, {
                          checklist: e.target.value
                            .split('\n')
                            .map((l) => l.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
