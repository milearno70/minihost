import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  root: path.resolve(__dirname, "frontend"),
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true
  },
  build: {
    outDir: path.resolve(__dirname, "dist-client"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "frontend/pages/index.html"),
        admin: path.resolve(__dirname, "frontend/pages/admin.html"),
        login: path.resolve(__dirname, "frontend/pages/login.html"),
        register: path.resolve(__dirname, "frontend/pages/register.html")
      }
    }
  }
});
