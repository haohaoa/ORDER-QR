import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

function showFatalError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err || 'Lỗi khởi tạo giao diện.');
  const host = document.getElementById('root') || document.body;
  if (!host) return;
  host.innerHTML =
    '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;padding:24px;font-family:system-ui,-apple-system,sans-serif">' +
    '<div style="max-width:420px;width:100%;background:#fff;border:1px solid #fecdd3;border-radius:16px;padding:24px;text-align:center;box-shadow:0 10px 25px rgba(15,23,42,.08)">' +
    '<h2 style="margin:0 0 8px;font-size:18px;font-weight:800;color:#be123c">Không thể tải giao diện</h2>' +
    '<p style="margin:0 0 16px;font-size:12px;color:#475569;word-break:break-word">' +
    msg.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch] || ch)) +
    '</p>' +
    '<button onclick="location.reload()" style="background:#0f172a;color:#fff;border:none;border-radius:12px;padding:10px 20px;font-size:12px;font-weight:700;cursor:pointer">Tải lại trang</button>' +
    '</div></div>';
}

function mountApp() {
  try {
    const rootEl = document.getElementById('root');
    if (!rootEl) {
      showFatalError('Không tìm thấy thẻ #root trong trang HTML.');
      return;
    }
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  } catch (err) {
    showFatalError(err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountApp, { once: true });
} else {
  mountApp();
}

// Đăng ký Service Worker cho PWA (chạy ngoài GAS, trên Cloudflare Pages HTTPS)
if ('serviceWorker' in navigator && !window.google?.script?.run) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
