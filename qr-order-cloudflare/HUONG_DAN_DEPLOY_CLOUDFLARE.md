# Hướng dẫn Deploy OrderQR lên Cloudflare (0đ, KHÔNG cần Google Apps Script)

Thư mục này là bản **Cloudflare Pages + Workers + D1 SQL** hoàn chỉnh (bản gốc `qr-order-gas/` vẫn giữ nguyên làm dự phòng).

- **Tốc độ API**: 0.05 – 0.2 giây (nhanh gấp 10–20 lần GAS)
- **Database D1 SQLite**: 5 GB miễn phí (~5 triệu đơn hàng), không cần `ScriptLock`
- **Cloudflare Pages**: Tên miền cố định `.pages.dev`, **giữ 100% `localStorage`**, **không có thanh cảnh báo Google**
- **Telegram Webhook**: Trực tiếp, **0.5 giây**, không bao giờ bị lỗi `302 Found`
- **Không cần thẻ ngân hàng** (dùng URL ảnh / ImgBB miễn phí — hoặc bật thêm R2 nếu muốn)

---

## Bước 1: Đăng nhập Cloudflare trên máy tính
```bash
cd qr-order-cloudflare
npx wrangler login
```

## Bước 2: Tạo Database Cloudflare D1 (SQL)
```bash
npx wrangler d1 create orderqr-db
```
Copy `database_id` được in ra → mở file [wrangler.toml](file:///c:/Users/hao/Documents/DA_ORDER_QR/qr-order-cloudflare/wrangler.toml) và thay `YOUR_D1_DATABASE_ID` bằng ID đó.

Sau đó tạo toàn bộ 24 bảng + dữ liệu mẫu:
```bash
npx wrangler d1 execute orderqr-db --remote --file=./schema.sql
```

## Bước 3: Deploy Backend API (Cloudflare Worker)
```bash
npx wrangler deploy
```
Bạn sẽ nhận được link API dạng:
```
https://orderqr-api.<ten-tai-khoan>.workers.dev
```

*(Tùy chọn upload ảnh miễn phí không cần thẻ)*: lấy key tại `api.imgbb.com` rồi chạy:
```bash
npx wrangler secret put IMGBB_API_KEY
```

## Bước 4: Build & Deploy Giao diện (Cloudflare Pages)
Tạo file `.env.production` (copy từ `.env.example`) và điền URL Worker vừa nhận:
```
VITE_API_URL=https://orderqr-api.<ten-tai-khoan>.workers.dev
```
Sau đó cài package, build và đẩy lên Cloudflare Pages:
```bash
npm install
npm run build
npx wrangler pages deploy dist --project-name=orderqr-web
```
Bạn sẽ nhận được link web cố định:
```
https://orderqr-web.pages.dev
```

*(Khuyên dùng)*: Mở [wrangler.toml](file:///c:/Users/hao/Documents/DA_ORDER_QR/qr-order-cloudflare/wrangler.toml), bỏ `#` dòng `PUBLIC_APP_URL` và điền `https://orderqr-web.pages.dev`, rồi chạy lại `npx wrangler deploy` để link QR & nút mở app trên Telegram luôn trỏ đúng domain cố định.

## Bước 5: Đăng nhập & kết nối Telegram
1. Mở `https://orderqr-web.pages.dev` → đăng nhập Admin mặc định:
   - Email: `admin@orderqr.local`
   - Mật khẩu: `Admin@123` *(đổi ngay khi bàn giao quán!)*
2. Vào tab **Telegram** → dán Bot Token từ `@BotFather` → bấm **Lưu & Kiểm tra**.
3. Dán link Worker `https://orderqr-api.<ten-tai-khoan>.workers.dev/telegram/webhook` vào ô **Kích hoạt siêu tốc** → bấm kích hoạt là xong!
