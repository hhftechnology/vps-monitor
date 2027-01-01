/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import tanstackRouter from "@tanstack/router-plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// https://vitejs.dev/config/
export default defineConfig({
	plugins: [
		tanstackRouter({
			target: "react",
			autoCodeSplitting: true,
		}),
		viteReact(),
		tailwindcss(),
	],
	resolve: {
		alias: {
			"@": resolve(import.meta.dirname, "./src"),
		},
	},
	test: {
		environment: "jsdom",
		setupFiles: ["./src/test/setup.ts"],
	},
	server: {
		host: "127.0.0.1",
		port: 5173,
		proxy: {
			// Proxy API requests to the backend during development
			"/api": {
				target: "http://127.0.0.1:6789",
				// The container terminal talks over a websocket on the same path, and
				// the server rejects an upgrade whose Origin host differs from the
				// request Host. Rewriting the origin would make every dev exec fail
				// that check, so leave both pointing at the dev server.
				changeOrigin: false,
				ws: true,
			},
		},
	},
});
