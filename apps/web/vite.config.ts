import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import ts from "typescript";
import { atelierRegularBuild } from "../../packages/ui/src/atelier-build.mjs";

export default defineConfig({
  plugins: [atelierRegularBuild(ts), react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3000" },
  },
});
