import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root:fileURLToPath(new URL("./pages-client/",import.meta.url)),
  base:"./",
  publicDir:false,
  oxc:{jsx:{runtime:"automatic"}},
  build:{
    outDir:fileURLToPath(new URL("./pages-dist/",import.meta.url)),
    emptyOutDir:true,
  },
});
