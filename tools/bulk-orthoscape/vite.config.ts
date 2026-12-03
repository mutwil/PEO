import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    lib: { entry: "src/Explorer.tsx", formats: ["es"], fileName: () => "Explorer.mjs" },
    minify: true,
    rollupOptions: { external: /^(react|react-dom)(\/|$)/ },
  },
});
