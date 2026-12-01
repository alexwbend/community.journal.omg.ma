import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // Scan the application's entry only: by default Vite crawls every .html under the root,
    // including the archived attempts in laboratory/, whose dependencies are not installed here.
    entries: ["index.html"],
  },
});
