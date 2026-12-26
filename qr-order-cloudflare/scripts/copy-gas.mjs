import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcHtml = path.join(root, 'dist-gas', 'index.html');
const destGas = path.join(root, 'gas', 'Index.html');

if (!fs.existsSync(srcHtml)) {
  console.error('Missing built file:', srcHtml);
  process.exit(1);
}

let html = fs.readFileSync(srcHtml, 'utf8');

// Chuyển inline <script type="module"> từ <head> xuống cuối <body> sau <div id="root"></div>
// và chuyển thành <script> thường để chạy ổn định trong iframe HtmlService của Google Apps Script.
const scriptRe = /<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/i;
const match = html.match(scriptRe);
if (match) {
  const jsCode = match[1];
  html = html.replace(scriptRe, '');
  const safeErrorGuard =
    '<script>(function(){function show(m){var r=document.getElementById("root");if(!r||r.children.length>0)return;r.innerHTML=\'<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;padding:24px;font-family:system-ui,sans-serif"><div style="max-width:420px;width:100%;background:#fff;border:1px solid #fecdd3;border-radius:16px;padding:24px;text-align:center"><h2 style="margin:0 0 8px;font-size:16px;color:#be123c">Lỗi tải ứng dụng</h2><p style="margin:0 0 14px;font-size:12px;color:#475569;word-break:break-word">\'+String(m||"Unknown error").replace(/[<>&]/g,"")+\'</p><button onclick="location.reload()" style="background:#0f172a;color:#fff;border:0;border-radius:10px;padding:8px 18px;font-weight:700">Tải lại</button></div></div>\';}window.addEventListener("error",function(e){show(e.message||(e.error&&e.error.message));});window.addEventListener("unhandledrejection",function(e){var x=e.reason;show(x&&(x.message||String(x)));});})();</script>';
  const bodyCloseIdx = html.lastIndexOf('</body>');
  if (bodyCloseIdx !== -1) {
    html =
      html.slice(0, bodyCloseIdx) +
      safeErrorGuard +
      '\n    <script>' +
      jsCode +
      '</script>\n  ' +
      html.slice(bodyCloseIdx);
  }
}

fs.mkdirSync(path.dirname(destGas), { recursive: true });
fs.writeFileSync(destGas, html, 'utf8');
const stats = fs.statSync(destGas);
console.log(`✅ Built single-file GAS HTML: ${destGas} (${(stats.size / 1024).toFixed(1)} KB)`);
