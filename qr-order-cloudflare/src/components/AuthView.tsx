import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Lock, User as UserIcon } from 'lucide-react';
import { apiRequest, setSavedToken } from '../services/api';
import type { User } from '../types';
import { useDialog } from './AppDialogProvider';
import { BrandLogo } from './BrandLogo';

interface AuthViewProps {
  onSuccess: (user: User) => void;
  onBackToGuest: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({ onSuccess, onBackToGuest }) => {
  const { toast } = useDialog();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.35)] border border-white/20"
      >
        <div className="flex items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="h-10 w-10 rounded-xl shadow-sm" />
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-slate-900 leading-tight">OrderQR</h1>
              <p className="truncate text-xs text-slate-500">Đăng nhập quản trị</p>
            </div>
          </div>
          <button
            onClick={onBackToGuest}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Menu QR
          </button>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tài khoản / Email</label>
            <div className="relative">
              <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Nhập tên tài khoản hoặc email"
                className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Mật khẩu</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type={showPass ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                className="w-full rounded-xl border border-slate-300 pl-10 pr-10 py-2.5 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
              <button
                type="button"
                aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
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
        </form>
      </motion.div>
    </div>
  );
};
