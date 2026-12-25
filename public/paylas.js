/*
 * Telefondaki "Paylaş" menüsü (share_target): paylaşılan ekran görüntüsü ya da grafik linki buraya POST olarak gelir. Görüntüler
 * uygulamanın alacağı kutuya konur (lib/launch · takeSharedShots), link ise adresle taşınır. Workbox'ın servis çalışanına eklenir.
 */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'POST' || new URL(event.request.url).pathname !== '/paylas') return;
  event.respondWith(
    (async () => {
      const to = new URL('/', self.location.origin);
      try {
        const form = await event.request.formData();
        const files = form.getAll('goruntu').filter((f) => f instanceof File && f.size > 0);
        if (files.length) {
          await caches.delete('paylasilan-goruntuler');
          const box = await caches.open('paylasilan-goruntuler');
          await Promise.all(files.map((f, i) => box.put(`/paylasilan/${i}`, new Response(f, { headers: { 'Content-Type': f.type || 'image/png' } }))));
          to.searchParams.set('ac', 'goruntu');
        } else {
          for (const key of ['paylas_baslik', 'paylas_metin', 'paylas_link']) {
            const v = form.get(key);
            if (typeof v === 'string' && v) to.searchParams.set(key, v);
          }
        }
      } catch {
        /* okunamayan paylaşımda uygulama yalnızca açılır */
      }
      return Response.redirect(to, 303);
    })(),
  );
});
