import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Mail, UtensilsCrossed } from 'lucide-react';
import { apiRequest, isGasEnvironment, setSavedToken } from '../services/api';
import type { User } from '../types';
import { useDialog } from './AppDialogProvider';

interface AuthViewProps {
  onSuccess: (user: User) => void;
  onBackToGuest: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({ onSuccess, onBackToGuest }) => {
  const { toast } = useDialog();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('admin@orderqr.local');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await apiRequest<{ token: string; user: User }>('authLogin', { email, password });
    setLoading(false);
    if (!res.ok) {
      toast(res.error || 'Đăng nhập thất bại', 'error');
      return;
    }
    setSavedToken(res.token);
    toast(`Xin chào ${res.user.fullName}!`, 'success');
    onSuccess(res.user);
  };

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('Admin@123');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-200"
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">OrderQR</h1>
              <p className="text-xs text-slate-500">Cổng vận hành Nhân viên & Chủ quán</p>
            </div>
          </div>
          <button
            onClick={onBackToGuest}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Menu QR
          </button>
        </div>

        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
          <b>Đăng nhập nội bộ:</b> Tài khoản nhân viên chỉ do <b>Chủ quán</b> tạo, chỉnh sửa và phân quyền trong trang <b>Tài khoản &amp; Quyền</b>.
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email đăng nhập</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten@quancuaban.com"
                className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Mật khẩu</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 px-3.5 pr-10 py-2.5 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-amber-600 transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}
          </button>

          {!isGasEnvironment() && (
            <div className="pt-4 border-t border-slate-100">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Tài khoản demo (môi trường Local)
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => fillDemo('admin@orderqr.local')}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                >
                  Chủ quán
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('bep@orderqr.local')}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Bếp / Pha chế
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('thungan@orderqr.local')}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Thu ngân
                </button>
              </div>
            </div>
          )}
        </form>
      </motion.div>
    </div>
  );
};
