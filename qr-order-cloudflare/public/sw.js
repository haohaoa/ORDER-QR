// OrderQR Service Worker (PWA + Web Push Notifications + Deep Link)
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'OrderQR',
    body: 'Có đơn hàng mới!',
    url: '/?tab=orders',
    tag: 'orderqr-alert',
    requireInteraction: true,
    vibrate: [400, 150, 400, 150, 400, 300, 600, 200, 600],
  };
  try {
    if (event.data) data = Object.assign(data, event.data.json());
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    (async () => {
      // Bắn tín hiệu tức thì vào các tab/app đang mở để tự tải đơn mới ngay lập tức (0s trễ, giảm ~90% lượt polling!)
      try {
        const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clientsList) {
          client.postMessage({
            type: 'ORDER_PUSH_SYNC',
            title: data.title || 'OrderQR',
            body: data.body || '',
            url: data.url || '/?tab=orders',
            tag: data.tag || 'orderqr-alert',
          });
        }
      } catch {}

      await self.registration.showNotification(data.title || 'OrderQR', {
        body: data.body || 'Có cập nhật đơn hàng mới',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        vibrate: Array.isArray(data.vibrate) ? data.vibrate : [400, 150, 400, 150, 400, 300, 600, 200, 600],
        tag: data.tag || 'orderqr-alert',
        renotify: true,
        requireInteraction: true,
        silent: false,
        data: { url: data.url || '/?tab=orders' },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/?tab=orders';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          try {
            client.postMessage({ type: 'OPEN_NOTIFICATION', url: targetUrl });
          } catch {}
          if ('navigate' in client) {
            try {
              await client.navigate(targetUrl);
            } catch {}
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
