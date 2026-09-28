import { defineConfig } from "vite";

export default defineConfig({
	preview: {
		proxy: {
			// 与 vite.config.ts 对齐：生产预览（offline 套件用）也必须把
			// realtime WebSocket 升级代理到实时服务，而非常规 /v1 API。
			"/v1/realtime": {
				target: "ws://127.0.0.1:8765",
				ws: true,
				changeOrigin: false,
			},
			"/public-share": {
				target: "ws://127.0.0.1:8765",
				ws: true,
				changeOrigin: false,
			},
			"/v1": {
				target: "http://127.0.0.1:8000",
				changeOrigin: false,
			},
		},
	},
});