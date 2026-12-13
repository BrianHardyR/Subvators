// Vue pages live in app/ and are built into dist/ beside the rest of the site (see app/build.ts).
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";
import { appRoot, pages } from "./app/pages.js";

export default defineConfig({
  root: appRoot,
  publicDir: false,
  // Absolute addresses like /images/logo.PNG are the site's own files, served as they are.
  plugins: [vue({ template: { transformAssetUrls: { includeAbsolute: false } } })],
  resolve: { alias: { "@": appRoot, "@shared": resolve(appRoot, "..", "shared") } },
  build: {
    outDir: resolve(appRoot, "..", process.env.SV_OUT || "dist"),
    emptyOutDir: false, // app/build.ts puts the rest of the site there first
    assetsDir: "assets",
    target: "es2020",
    rollupOptions: { input: pages },
  },
});
