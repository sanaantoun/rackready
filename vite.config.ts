import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import agents from "agents/vite";

export default defineConfig({
  plugins: [agents(), react(), cloudflare(), tailwindcss()],
  server: {
    watch: {
      // The Cloudflare plugin restarts the dev server in-process when these
      // change (including on a git branch switch). With Vite 8 that restart
      // leaves dependency requests hanging and the page blank. Ignore them;
      // after editing wrangler config, stop and re-run `npm run dev`.
      ignored: ["**/wrangler.jsonc", "**/.dev.vars*"]
    }
  }
});
