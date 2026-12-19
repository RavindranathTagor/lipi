import { defineConfig } from "vite";

export default defineConfig({
  root: "formatter",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  worker: { format: "es" },
  server: {
    watch: { ignored: ["**/public/ai/**"] },
    fs: {
      allow: [".", "../node_modules"],
      deny: ["**/.env*", "**/.git/**", "**/.paper/**", "**/.secrets/**", "**/*.pem"]
    }
  },
});
