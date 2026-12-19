import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";

// The regular public folder can contain a cached browser model. Only ship
// the two brand assets in the API build, even after a browser-only build.
const apiAssets = {
  name: "lipi-api-assets",
  apply: "build",
  async generateBundle() {
    for (const fileName of ["lipi.svg", "mark.svg"]) {
      const source = await readFile(new URL("./formatter/public/" + fileName, import.meta.url));
      this.emitFile({ type: "asset", fileName, source });
    }
  },
};

// The heading worker explicitly loads the single-threaded CPU runtime under
// /runtime. Vite also emits a larger unused asyncify variant from onnxruntime.
const trimHostedRuntime = {
  name: "lipi-trim-hosted-runtime",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    for (const name of Object.keys(bundle)) {
      if (/^assets\/ort-wasm-simd-threaded\.asyncify-[\w-]+\.wasm$/.test(name)) delete bundle[name];
    }
  },
};

export default defineConfig(({ mode }) => {
  const hosted = mode === "amplify";
  const api = !hosted && (mode === "api" || process.env.VITE_LIPI_AI_MODE === "api");
  return {
    root: "formatter",
    define: {
      "import.meta.env.VITE_LIPI_AI_MODE": JSON.stringify(api ? "api" : "browser"),
      "import.meta.env.LIPI_HOSTED": JSON.stringify(hosted),
    },
    plugins: hosted ? [trimHostedRuntime] : api ? [apiAssets] : [],
    build: {
      outDir: hosted ? "../dist-host" : api ? "../dist-api" : "../dist",
      copyPublicDir: !api, emptyOutDir: true, target: "es2022",
      // Vite otherwise builds the worker and its WASM before tree-shaking
      // the unreachable browser fallback in ai.js.
      rollupOptions: api ? { external: ["./ai-worker.js?worker"] } : {},
    },
    worker: { format: "es" },
    server: {
      watch: { ignored: ["**/public/ai/**"] },
      fs: {
        allow: [".", "../node_modules"],
        deny: ["**/.env*", "**/.git/**", "**/.paper/**", "**/.secrets/**", "**/*.pem"]
      }
    },
  };
});
