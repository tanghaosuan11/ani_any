import { resolve } from "node:path";
import { defineConfig } from "vite";

/** 内嵌播放器单独构建：单入口、单 chunk、资源全内联；demo 的 dev 插件不进这条构建。 */
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist-embed",
    target: "es2020",
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(import.meta.dirname, "embed.html"),
      output: { inlineDynamicImports: true, entryFileNames: "embed.js", chunkFileNames: "embed-[hash].js" },
    },
  },
});
