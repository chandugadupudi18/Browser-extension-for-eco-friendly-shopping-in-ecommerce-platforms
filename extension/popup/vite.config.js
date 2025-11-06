import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: ".",
  base: "",
  build: {
    outDir: "dist", // builds to /extension/popup/dist
    emptyOutDir: true,
    rollupOptions: { input: "index.html" },
  },
});
