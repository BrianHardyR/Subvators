// Vue pages live in app/ and are built into dist/ beside the rest of the site (see app/build.ts).
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";
import { appRoot, pages } from "./app/pages.js";

export default defineConfig({
  root: appRoot,
  publicDir: false,
  plugins: [vue()],
  resolve: { alias: { "@shared": resolve(appRoot, "shared"), "@types": resolve(appRoot, "..", "shared") } },
  build: {
    outDir: resolve(appRoot, "..", "dist"),
    emptyOutDir: false, // app/build.ts puts the rest of the site there first
    assetsDir: "assets",
    target: "es2020",
    rollupOptions: { input: pages },
  },
});
