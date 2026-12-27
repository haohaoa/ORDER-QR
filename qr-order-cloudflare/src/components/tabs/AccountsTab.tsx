import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import {
  ROLE_PRESETS,
  type RolePreset,
  type User,
  type UserPermissions,
  type Workflow,
} from '../../types';
import { formatVnd, getActiveWorkflowSteps } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface AccountsTabProps {
  currentUser: User;
  users: User[];
  workflows: Workflow[];
  onRefresh: () => void;
}

interface UserFormState {
  id?: string;
  updatedAt?: string;
  fullName: string;
  department: string;
  email: string;
  password: string;
  status: 'active' | 'locked' | 'pending';
  rolePreset: RolePreset;
  hourlyRate: number;
  permissions: UserPermissions;
}

interface StaffAttendanceSummary {
  userId: string;
  fullName: string;
  email: string;
  isOnShift: boolean;
  hourlyRate: number;
  shifts: number;
  totalMinutes: number;
  totalEarned: number;
}

export const AccountsTab: React.FC<AccountsTabProps> = ({
  currentUser,
  users,
  workflows,
  onRefresh,
}) => {
  const { confirm, toast } = useDialog();
  const [form, setForm] = useState<UserFormState | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [attMonth, setAttMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [attSummary, setAttSummary] = useState<StaffAttendanceSummary[]>([]);
  const [attLoading, setAttLoading] = useState(false);

  const loadAttendance = async (monthVal = attMonth) => {
    setAttLoading(true);
    const res = await apiRequest<{ staffSummary?: StaffAttendanceSummary[] }>('getAttendanceSummary', {
      month: monthVal,
    });
    setAttLoading(false);
    if (res.ok && Array.isArray(res.staffSummary)) {
      setAttSummary(res.staffSummary);
    }
  };

  useEffect(() => {
    void loadAttendance(attMonth);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attMonth]);

  // Chỉ hiển thị đúng các quyền bước ĐANG BẬT trong quy trình hiện tại
  const stepOptions = useMemo(() => {
    return getActiveWorkflowSteps(workflows).map((s) => ({ id: s.id, label: s.name }));
  }, [workflows]);

  const activeStepIdSet = useMemo(() => new Set(stepOptions.map((s) => s.id)), [stepOptions]);

  // Chỉ hiện các vai trò nhanh phù hợp với quy trình đang bật (Quản lý luôn giữ)
  const availablePresets = useMemo(() => {
    return (Object.keys(ROLE_PRESETS) as Exclude<RolePreset, 'custom'>[]).filter((preset) => {
      if (preset === 'manager') return true;
      return ROLE_PRESETS[preset].permissions.steps.some((st) => activeStepIdSet.has(st));
    });
  }, [activeStepIdSet]);

  const filterStepsToActive = (steps: string[]) => steps.filter((st) => activeStepIdSet.has(st));

  const openCreate = () => {
    setShowPass(false);
    const defaultSteps = stepOptions.length > 0 ? [stepOptions[0].id] : [];
    const defaultPreset: RolePreset =
      availablePresets.includes('waiter')
        ? 'waiter'
        : availablePresets.includes('kitchen')
        ? 'kitchen'
        : 'custom';
    setForm({
      fullName: '',
      department: stepOptions.length === 1 ? stepOptions[0].label : 'Nhân viên - Ca sáng',
      email: '',
      password: '',
      status: 'active',
      rolePreset: defaultPreset,
      hourlyRate: 25000,
      permissions: { steps: defaultSteps, manageGeneral: false, adminAccounts: false },
    });
  };

  const openEdit = (u: User) => {
    setShowPass(false);
    setForm({
      id: u.id,
      updatedAt: u.updatedAt,
      fullName: u.fullName,
      department: u.department,
      email: u.email,
      password: '',
      status: u.status,
      rolePreset: u.rolePreset,
      hourlyRate: Number(u.hourlyRate || 0),
      permissions: {
        steps: [...(u.permissions.steps || [])],
        manageGeneral: !!u.permissions.manageGeneral,
        adminAccounts: !!u.permissions.adminAccounts,
      },
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;

    if (!form.id) {
      if (form.password.length < 6) {
        toast('Mật khẩu tối thiểu 6 ký tự.', 'warning');
        return;
      }
      const res = await apiRequest('createUser', {
        fullName: form.fullName.trim(),
        department: form.department.trim(),
        email: form.email.trim(),
        password: form.password,
        status: form.status,
        rolePreset: form.rolePreset,
        hourlyRate: Math.max(0, Number(form.hourlyRate || 0)),
        permissions: form.permissions,
      });
      if (!res.ok) {
        toast(res.error || 'Không thể tạo tài khoản', 'error');
        return;
      }
      toast(`Đã tạo tài khoản nhân viên "${form.fullName}"!`, 'success');
      setForm(null);
      onRefresh();
    } else {
      const res = await apiRequest('updateUserAccess', {
        id: form.id,
        updatedAt: form.updatedAt,
        fullName: form.fullName.trim(),
        department: form.department.trim(),
        newPassword: form.password.trim() || undefined,
        status: form.status,
        rolePreset: form.rolePreset,
        hourlyRate: Math.max(0, Number(form.hourlyRate || 0)),
        permissions: form.permissions,
      });
      if (!res.ok) {
        toast(res.error || 'Không thể cập nhật tài khoản', 'error');
        return;
      }
      toast(`Đã cập nhật tài khoản "${form.fullName}"!`, 'success');
      setForm(null);
      onRefresh();
    }
  };

  const updateUserQuick = async (target: User, patch: Partial<User>) => {
    const res = await apiRequest('updateUserAccess', {
      id: target.id,
      updatedAt: target.updatedAt,
      status: patch.status ?? target.status,
      rolePreset: patch.rolePreset ?? target.rolePreset,
      permissions: patch.permissions ?? target.permissions,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể cập nhật quyền', 'error');
      return;
    }
    toast(`Đã cập nhật ${target.email}`, 'success');
    onRefresh();
  };

  const handleDelete = async (u: User) => {
    if (u.id === currentUser.id) {
      toast('Không thể tự xóa tài khoản đang đăng nhập.', 'warning');
      return;
    }
    const ok = await confirm(
      'Xóa tài khoản nhân viên',
      `Xóa vĩnh viễn tài khoản "${u.fullName}" (${u.email})? Nhân viên này sẽ bị đăng xuất ngay lập tức.`,
      { danger: true, confirmText: 'Xóa tài khoản' }
    );
    if (!ok) return;
    const res = await apiRequest('deleteUser', { id: u.id });
    if (!res.ok) {
      toast(res.error || 'Không thể xóa tài khoản', 'error');
      return;
    }
    toast(`Đã xóa tài khoản ${u.email}`, 'success');
    onRefresh();
  };

  const applyPresetToCard = (target: User, preset: Exclude<RolePreset, 'custom'>) => {
    void updateUserQuick(target, {
      status: 'active',
      rolePreset: preset,
      permissions: {
        ...ROLE_PRESETS[preset].permissions,
        steps: filterStepsToActive(ROLE_PRESETS[preset].permissions.steps),
      },
    });
  };

  const toggleStepCard = (target: User, stepId: string) => {
    const steps = target.permissions.steps || [];
    const next = steps.includes(stepId) ? steps.filter((s) => s !== stepId) : [...steps, stepId];
    void updateUserQuick(target, {
      rolePreset: 'custom',
      permissions: { ...target.permissions, steps: next },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">
            Chỉ <b>Chủ quán</b> mới được <b>thêm, sửa, xóa &amp; phân quyền</b> tài khoản nhân viên.
          </p>
          <p className="text-xs text-amber-800 mt-1">
            Quyền đang đồng bộ theo quy trình hiện tại ({stepOptions.length} bước):{' '}
            <b>{stepOptions.map((s) => s.label).join(' → ')}</b>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-600 transition cursor-pointer shadow-xs"
          >
            <UserPlus className="h-4 w-4" /> Tạo tài khoản nhân viên
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {users.map((u) => {
          const isSelf = u.id === currentUser.id;
          const hasValidActiveStep =
            u.permissions.manageGeneral ||
            u.permissions.adminAccounts ||
            stepOptions.some((st) => (u.permissions.steps || []).includes(st.id));
          return (
            <div
              key={u.id}
              className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
                !hasValidActiveStep && u.status === 'active'
                  ? 'border-rose-300 ring-1 ring-rose-100'
                  : 'border-slate-200'
              }`}
            >
              {!hasValidActiveStep && u.status === 'active' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-900">
                  <span>
                    <b>Lệch quy trình:</b> Nhân viên này <b>không còn nhận thông báo</b> vì chưa có quyền bước đang bật ({stepOptions.map((s) => s.label).join(', ')}).
                  </span>
                  {stepOptions[0] && (
                    <button
                      onClick={() =>
                        updateUserQuick(u, {
                          rolePreset: stepOptions[0].id === 'kitchen' ? 'kitchen' : 'custom',
                          permissions: { ...u.permissions, steps: [stepOptions[0].id] },
                        })
                      }
                      className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      Chuyển sang {stepOptions[0].label}
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">{u.fullName}</h3>
                    {isSelf && (
                      <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                        Bạn
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        u.isOnShift
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${u.isOnShift ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {u.isOnShift ? 'Đang trong ca' : 'Nghỉ ca'}
                    </span>
                    {Number(u.hourlyRate || 0) > 0 && (
                      <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        {formatVnd(Number(u.hourlyRate || 0))}/giờ
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        u.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : u.status === 'pending'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {u.status === 'active' ? 'Đang hoạt động' : u.status === 'pending' ? 'Chờ duyệt' : 'Đã khóa'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {u.email} • {u.department}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => openEdit(u)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Sửa / Đổi MK
                  </button>
                  {u.status !== 'active' ? (
                    <button
                      onClick={() => updateUserQuick(u, { status: 'active' })}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Kích hoạt
                    </button>
                  ) : (
                    !isSelf && (
                      <button
                        onClick={() => updateUserQuick(u, { status: 'locked' })}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" /> Khóa
                      </button>
                    )
                  )}
                  {!isSelf && (
                    <button
                      onClick={() => handleDelete(u)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      title="Xóa tài khoản"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Presets (đồng bộ theo quy trình đang bật) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 mr-1">Vai trò nhanh:</span>
                {availablePresets.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => applyPresetToCard(u, preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      u.rolePreset === preset
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {ROLE_PRESETS[preset].label}
                  </button>
                ))}
              </div>

              {/* Granular Permissions (chỉ hiện các bước ĐANG BẬT) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-xs">
                {stepOptions.map((st) => (
                  <label key={st.id} className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(u.permissions.steps || []).includes(st.id)}
                      onChange={() => toggleStepCard(u, st.id)}
                    />
                    {st.label}
                  </label>
                ))}
                <label className="flex items-center gap-1.5 font-semibold text-amber-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!u.permissions.manageGeneral}
                    onChange={(e) =>
                      updateUserQuick(u, {
                        rolePreset: 'custom',
                        permissions: { ...u.permissions, manageGeneral: e.target.checked },
                      })
                    }
                  />
                  Quản lý chung
                </label>
                <label className="flex items-center gap-1.5 font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!u.permissions.adminAccounts}
                    onChange={(e) =>
                      updateUserQuick(u, {
                        rolePreset: 'custom',
                        permissions: { ...u.permissions, adminAccounts: e.target.checked },
                      })
                    }
                  />
                  <ShieldCheck className="h-3.5 w-3.5" /> Chủ quán (TK)
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bảng Chấm công & Tính lương theo tháng */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-amber-600" /> Bảng chấm công &amp; Tính lương
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Nhân viên chưa Check-in sẽ tự động tạm tắt thông báo đơn hàng.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="month"
              value={attMonth}
              onChange={(e) => setAttMonth(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 px-2.5 text-xs font-bold text-slate-800"
            />
            <button
              type="button"
              onClick={() => void loadAttendance(attMonth)}
              disabled={attLoading}
              aria-label="Tải lại bảng công"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${attLoading ? 'animate-spin text-amber-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto thin-scroll">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2 font-bold">Nhân viên</th>
                <th className="px-3 py-2 font-bold">Trạng thái</th>
                <th className="px-3 py-2 font-bold text-right">Số ca</th>
                <th className="px-3 py-2 font-bold text-right">Tổng giờ</th>
                <th className="px-3 py-2 font-bold text-right">Lương/giờ</th>
                <th className="px-3 py-2 font-bold text-right">Thành tiền</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attSummary.map((row) => (
                <tr key={row.userId}>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-slate-900">{row.fullName}</div>
                    <div className="text-[10px] text-slate-400">{row.email}</div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        row.isOnShift ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${row.isOnShift ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {row.isOnShift ? 'Trong ca' : 'Ngoài ca'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-slate-700">{row.shifts}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-slate-700">
                    {(row.totalMinutes / 60).toFixed(1)}h
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600">{formatVnd(row.hourlyRate)}</td>
                  <td className="px-3 py-2.5 text-right font-extrabold text-amber-700">
                    {formatVnd(row.totalEarned)}
                  </td>
                </tr>
              ))}
              {attSummary.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                    {attLoading ? 'Đang tải bảng chấm công...' : 'Chưa có dữ liệu chấm công trong tháng này.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Staff Account Modal */}
      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveForm}
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto thin-scroll"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                {form.id ? 'Chỉnh sửa tài khoản nhân viên' : 'Tạo tài khoản nhân viên mới'}
              </h3>
              <button type="button" onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên *</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Nguyễn Văn A"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bộ phận / Ca</label>
                <input
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="Phục vụ - Ca sáng"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email đăng nhập *</label>
              <input
                type="text"
                required
                disabled={!!form.id}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="nhanvien@quancuaban.com"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {form.id ? 'Đặt lại mật khẩu mới (bỏ trống nếu giữ nguyên)' : 'Mật khẩu * (tối thiểu 6 ký tự)'}
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required={!form.id}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 px-3 pr-10 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lương theo giờ (VNĐ / giờ) — tự tính tiền khi chấm công
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={form.hourlyRate || 0}
                onChange={(e) => setForm({ ...form, hourlyRate: Math.max(0, Number(e.target.value || 0)) })}
                placeholder="VD: 25000"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>

            {/* Role preset (đồng bộ theo quy trình) */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Chọn nhanh vai trò</label>
              <div className="flex flex-wrap gap-1.5">
                {availablePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        rolePreset: preset,
                        permissions: {
                          steps: filterStepsToActive(ROLE_PRESETS[preset].permissions.steps),
                          manageGeneral: ROLE_PRESETS[preset].permissions.manageGeneral,
                          adminAccounts: ROLE_PRESETS[preset].permissions.adminAccounts,
                        },
                      })
                    }
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      form.rolePreset === preset
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {ROLE_PRESETS[preset].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Permission checkboxes (chỉ hiện quyền bước ĐANG BẬT) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 gap-2 text-xs">
              {stepOptions.map((st) => (
                <label key={st.id} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={(form.permissions.steps || []).includes(st.id)}
                    onChange={() => {
                      const cur = form.permissions.steps || [];
                      const next = cur.includes(st.id) ? cur.filter((x) => x !== st.id) : [...cur, st.id];
                      setForm({ ...form, rolePreset: 'custom', permissions: { ...form.permissions, steps: next } });
                    }}
                  />
                  {st.label}
                </label>
              ))}
              <label className="flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!form.permissions.manageGeneral}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rolePreset: 'custom',
                      permissions: { ...form.permissions, manageGeneral: e.target.checked },
                    })
                  }
                />
                Quản lý chung
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!form.permissions.adminAccounts}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rolePreset: 'custom',
                      permissions: { ...form.permissions, adminAccounts: e.target.checked },
                    })
                  }
                />
                Chủ quán (Quản lý TK)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> {form.id ? 'Lưu thay đổi' : 'Tạo tài khoản'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* End modals */}
    </div>
  );
};
