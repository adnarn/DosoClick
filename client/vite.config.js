import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

const isTruthyEnv = (value) =>
  String(value ?? "").trim().toLowerCase() === "true";

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const useMock = process.env.VITE_USE_MOCK ?? env.VITE_USE_MOCK;

  if (command === "build" && mode === "production" && isTruthyEnv(useMock)) {
    throw new Error(
      "Production build failed: VITE_USE_MOCK=true is only allowed for pure-frontend demos. Set VITE_USE_MOCK=false and configure VITE_API_URL.",
    );
  }

  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 3001,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:4000",
          changeOrigin: true,
        },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
    },
  };
});
