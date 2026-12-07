// Service worker da Filipe Importados — notificações push (sininho).
//
// Recebe as notificações enviadas pela rota /api/push/notify e
// mostra no celular/computador mesmo com a loja fechada. Ao tocar
// na notificação, abre (ou foca) a loja — ou a página do produto,
// quando a notificação trouxer uma url nos dados.
//
// Este arquivo fica em public/sw.js e é servido em /sw.js. O
// registro é feito pelo componente PushBell (src/lib/PushBell.tsx).

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || "Filipe Importados";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: data.tag || undefined,
    data: { url: data.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url =
    (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (new URL(client.url).pathname === url && "focus" in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(url);
        }
      })
  );
});
