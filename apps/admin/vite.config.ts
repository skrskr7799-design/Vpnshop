import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import ts from "typescript";
import { atelierRegularBuild } from "../../packages/ui/src/atelier-build.mjs";

export default defineConfig({
  plugins: [atelierRegularBuild(ts), react()],
  server: {
    port: 5174,
    proxy: { "/api": "http://127.0.0.1:3001" },
  },
});
