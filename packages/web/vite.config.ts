import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5273,
    proxy: {
      // forward API + SSE to the daemon during dev
      "/api": {
        target: "http://localhost:4400",
        changeOrigin: true,
      },
    },
  },
});
