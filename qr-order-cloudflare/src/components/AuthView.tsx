import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Lock, User as UserIcon } from 'lucide-react';
import { apiRequest, setSavedToken } from '../services/api';
import type { User } from '../types';
import { useDialog } from './AppDialogProvider';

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
    <div className="min-h-screen bg-[#0a0f1a] text-white flex flex-col px-6 pt-[calc(20px+env(safe-area-inset-top))] pb-[calc(28px+env(safe-area-inset-bottom))]">
      {/* Top right back button */}
      <div className="flex justify-end w-full max-w-md mx-auto">
        <button
          type="button"
          onClick={onBackToGuest}
          className="inline-flex items-center gap-1.5 rounded-2xl border border-[#1f2a40] bg-[#0f1624] px-4 py-2.5 text-sm font-bold text-white/95 hover:bg-[#172136] transition cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Menu QR</span>
        </button>
      </div>

      {/* Centered dark login form — không dùng thẻ card trắng */}
      <div className="flex-1 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md"
        >
          <div className="mb-7">
            <h1 className="text-[40px] font-black tracking-tight leading-none">
              <span className="text-white">Order</span>
              <span className="text-[#f5b041]">QR</span>
            </h1>
            <p className="mt-2.5 text-[15px] font-medium text-[#8e9ab0]">
              Đăng nhập quản trị quán
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-bold text-white mb-2"
              >
                Tài khoản hoặc email
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-[#8e9ab0]" />
                <input
                  id="login-email"
                  type="text"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Nhập tài khoản"
                  className="w-full h-14 rounded-2xl border border-[#253047] bg-[#161e2e] pl-12 pr-4 text-[15px] text-white placeholder:text-[#66738a] focus:border-[#f0ae4a] focus:outline-none focus:ring-2 focus:ring-[#f0ae4a]/25 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-bold text-white mb-2"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-[#8e9ab0]" />
                <input
                  id="login-password"
                  type={showPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full h-14 rounded-2xl border border-[#253047] bg-[#161e2e] pl-12 pr-12 text-[15px] text-white placeholder:text-[#66738a] focus:border-[#f0ae4a] focus:outline-none focus:ring-2 focus:ring-[#f0ae4a]/25 transition"
                />
                <button
                  type="button"
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8e9ab0] hover:text-white transition cursor-pointer"
                >
                  {showPass ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-14 mt-2 rounded-2xl bg-[#f0ae4a] text-[16px] font-black text-[#0a0f1a] hover:bg-[#f6bc63] active:scale-[0.99] transition disabled:opacity-60 cursor-pointer shadow-lg shadow-[#f0ae4a]/10"
            >
              {loading ? 'Đang xác thực...' : 'Đăng nhập'}
            </button>
          </form>
        </motion.div>
      </div>
    </div>
  );
};
