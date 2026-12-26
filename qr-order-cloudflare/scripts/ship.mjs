import { execSync } from 'node:child_process';

const msg = process.argv.slice(2).join(' ').trim() || `Update ${new Date().toLocaleString('vi-VN')}`;

function run(cmd) {
  console.log(`\n▶ ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
}

try {
  // 1. Lưu code lên Git (chỉ add thư mục qr-order-cloudflare)
  run('git add .');
  try {
    execSync('git diff --cached --quiet', { stdio: 'ignore' });
    console.log('ℹ️ Không có thay đổi mới để commit Git.');
  } catch {
    run(`git commit -m "${msg.replace(/"/g, "'")}"`);
    run('git push origin main');
  }

  // 2. Cập nhật Backend API (Cloudflare Worker)
  run('npx wrangler deploy');

  // 3. Build & cập nhật Giao diện Web (Cloudflare Pages)
  run('npx vite build');
  run('npx wrangler pages deploy dist --project-name=orderqr-web --commit-dirty=true');

  console.log('\n✅ HOÀN TẤT: Đã lưu GitHub + Cập nhật API + Cập nhật Web!');
} catch (err) {
  console.error('\n❌ Lỗi khi chạy ship:', err.message);
  process.exit(1);
}
