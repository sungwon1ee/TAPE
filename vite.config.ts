import { defineConfig } from "vite";

// Relative, so the site works both at the root and under github.io/TAPE/.
export default defineConfig({
  base: "./",
  // Keep the small unicode-range font files out of the render-blocking stylesheet.
  build: { assetsInlineLimit: 0 },
});
