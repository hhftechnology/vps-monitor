import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const isCapacitor = process.env.CAPACITOR === "true";
const appVersion = process.env.VITE_APP_VERSION ?? process.env.npm_package_version ?? "0.0.0";
const appBuildTime = new Date().toISOString();

export default defineConfig(() => ({
  base: isCapacitor ? "./" : "/",
  server: {
    host: "127.0.0.1",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  build: {
    target: "esnext", // Fix esbuild destructuring issue with Capacitor
  },
  plugins: [
    react(),
    tailwindcss(),
    !isCapacitor &&
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["pwa-icon-192.png", "pwa-icon-512.png"],
        manifest: {
          name: "VPS Monitor",
          short_name: "VPS Monitor",
          description: "Docker container monitoring and management tool",
          theme_color: "#1c4475",
          background_color: "#ffffff",
          display: "standalone",
          orientation: "portrait",
          start_url: "/",
          icons: [
            {
              src: "/pwa-icon-192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "/pwa-icon-512.png",
              sizes: "512x512",
              type: "image/png",
            },
            {
              src: "/pwa-icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
          navigateFallbackDenylist: [/^\/~oauth/],
        },
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_BUILD_TIME__: JSON.stringify(appBuildTime),
  },
}));
