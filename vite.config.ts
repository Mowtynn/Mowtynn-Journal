import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/** Görüntü okuyucusunun iki dosyası paketten kopyalanır: sürümleri hep kütüphaneyle aynıdır (dil dosyası public/okuyucu'da) */
const readerFiles = (): Plugin => ({
  name: 'okuyucu-dosyalari',
  apply: 'build',
  generateBundle() {
    for (const file of ['tesseract.js/dist/worker.min.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js']) {
      this.emitFile({ type: 'asset', fileName: `okuyucu/${path.basename(file)}`, source: fs.readFileSync(path.resolve(__dirname, 'node_modules', file)) });
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), readerFiles(), VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        maximumFileSizeToCacheInBytes: 5000000,
        globPatterns: ['**/*.{js,css,html,ico,svg,woff2}'],
        // Görüntü okuyucusu (~4 MB) yalnızca ilk görüntüde iner, uygulamayla birlikte değil; indikten sonra cihazda kalır
        globIgnores: ['okuyucu/**', 'paylas.js'],
        importScripts: ['/paylas.js'],
        runtimeCaching: [{
          urlPattern: ({ url }) => url.pathname.startsWith('/okuyucu/'),
          handler: 'CacheFirst' as const,
          options: { cacheName: 'okuyucu-1', cacheableResponse: { statuses: [200] } },
        }],
        // /api istekleri asla index.html ile cevaplanmasın (SPA fallback bunları yutuyordu)
        navigateFallbackDenylist: [/^\/api\//],
        // Yeni sürüm yayınlanınca eski önbellek temizlensin ve yeni SW hemen devralsın
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
      devOptions: {
        enabled: false,
      },
      manifest: {
        id: '/',
        name: 'Trading Journal by Mowtynn',
        short_name: 'TradingJournal',
        description: 'İşlem günlüğü, performans analizi ve haftalık değerlendirme',
        theme_color: '#0B0C10',
        background_color: '#0B0C10',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'tr',
        // Uygulama açıkken gelen kısayol ya da paylaşım yeni pencere açmaz, açık olana gider. Sayfa o adrese geçer: paylaşılan görüntü
        // yalnızca böyle ulaşır (lib/launch)
        launch_handler: { client_mode: ['navigate-existing', 'auto'] },
        // Telefonda simgeye uzun basınca
        shortcuts: [
          { name: 'İşlem Ekle', url: '/?ac=islem', icons: [{ src: '/kisayol-islem.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Detaylı Analiz', url: '/?ac=analiz', icons: [{ src: '/kisayol-analiz.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Notlar', url: '/?ac=notlar', icons: [{ src: '/kisayol-notlar.png', sizes: '192x192', type: 'image/png' }] },
        ],
        // "Paylaş" → Trading Journal: TradingView'dan grafik linkiyle yeni işlem formu, galeriden ekran görüntüsüyle Görüntüden Kayıt
        share_target: {
          action: '/paylas',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'paylas_baslik', text: 'paylas_metin', url: 'paylas_link', files: [{ name: 'goruntu', accept: ['image/*'] }] },
        },
        icons: [
          {
            src: '/tj-icon-v6-64.png',
            sizes: '64x64',
            type: 'image/png'
          },
          {
            src: '/tj-icon-v6.svg',
            sizes: 'any',
            type: 'image/svg+xml'
          },
          {
            src: '/tj-icon-v6-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/tj-icon-v6-192-maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: '/tj-icon-v6-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/tj-icon-v6-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    }),],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      minify: 'esbuild',
      cssCodeSplit: true,
      reportCompressedSize: false,
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            // Not: önceki `id.includes('react')` kontrolü lucide-react,
            // react-hot-toast gibi paketleri de vendor-react içine çekiyordu. Artık yalnızca çekirdek paketler.
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
            if (/node_modules\/(firebase|@firebase)\//.test(id)) return 'vendor-firebase';
            if (/node_modules\/lucide-react\//.test(id)) return 'vendor-icons';
            // Görsel çıktı kütüphanesi (html-to-image) bilerek burada YOK: yalnızca indirme anında yüklenir, kendi parçasındadır.
          }
        }
      }
    },
    server: {
      // Canlı yenileme (HMR). Yerelde Vite sayfanın kendi portunu kullanır; HTTPS proxy arkasında çalışırken
      // HMR_CLIENT_PORT=443 verilir. Eski sabit 443 ayarı yerelde bağlantıyı her açılışta düşürüyordu.
      hmr: process.env.DISABLE_HMR === 'true'
        ? false
        : { overlay: false, ...(process.env.HMR_CLIENT_PORT ? { clientPort: Number(process.env.HMR_CLIENT_PORT) } : {}) },
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
