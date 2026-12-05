import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The page is built, and served by the example binary (cmd/example, with -agent), which has the chat's routes at the
// page's own origin and answers no other. It is not served by Vite's dev server: harness-ui ships its source as a git
// dependency, and the dev server serves such a package's CommonJS dependencies unconverted.
export default defineConfig({ plugins: [react(), tailwindcss()] })
