import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import path from "node:path"
import { fileURLToPath } from "node:url"

const websiteDirectory = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root: websiteDirectory,
  base: "/",
  plugins: [react()],
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  build: {
    outDir: path.join(websiteDirectory, "dist"),
    emptyOutDir: true,
  },
  server: {
    host: "0.0.0.0",
    port: 4175,
    strictPort: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 4176,
    strictPort: true,
  },
})
