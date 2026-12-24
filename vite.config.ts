// The app: a React PWA that works offline. Content comes from content/courses/* via tools/build-app-data.ts.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Courses with content (written by npm run app:data); the app offers only these.
const index = "app/public/data/index.json";
const courses = existsSync(index) ? Object.keys(JSON.parse(readFileSync(index, "utf8"))) : [];

export default defineConfig({
  root: "app",
  define: { __COURSES__: JSON.stringify(courses) },
  base: "./",
  // The phonemizer of the Piper library (espeak-ng in WebAssembly); the package does not export it.
  resolve: { alias: { "piper-phonemize": fileURLToPath(new URL("node_modules/@mintplex-labs/piper-tts-web/dist/piper-o91UDS6e.js", import.meta.url)) } },
  build: { outDir: "../dist", emptyOutDir: true },
  server: { host: true },
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the learner reloads (banner in the app), so a study session is never cut off.
      registerType: "prompt",
      includeAssets: ["icons/*.svg", "icons/*.png"],
      manifest: {
        name: "Slova & Cuvinte",
        short_name: "Slova",
        description: "Russian, Romanian and Turkish, A1 to B1",
        lang: "en",
        start_url: ".",
        scope: ".",
        display: "standalone",
        background_color: "#0f1115",
        theme_color: "#0f1115",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "icons/icon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,json}"],
        // Only the font subsets the courses use (Latin, Romanian, Cyrillic).
        globIgnores: ["**/*-{devanagari,greek,greek-ext,vietnamese}-*.woff2"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // The natural voices' runtime (ONNX Runtime, the espeak phonemizer), fetched from CDNs on first use: kept for
        // offline use. The voice models themselves are in the private file storage.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.href.startsWith("https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/") || url.href.startsWith("https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm"),
            handler: "CacheFirst",
            options: { cacheName: "voice-runtime", cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 20 } },
          },
        ],
      },
    }),
  ],
});
