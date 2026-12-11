import { defineConfig } from "vite";

// The model server (FastAPI) runs on port 8000. During `npm run dev` the page runs on port 5173
// and forwards these paths to it, so the browser only ever talks to one address.
const API = "http://127.0.0.1:8000";

export default defineConfig({
  server: {
    port: 5173,
    proxy: { "/predict": API, "/health": API, "/configs": API },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    // styleguide.html shows every component of the design system (see DESIGN.md)
    rollupOptions: { input: { main: "index.html", styleguide: "styleguide.html" } },
  },
});
