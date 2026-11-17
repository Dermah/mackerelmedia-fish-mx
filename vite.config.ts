import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// base './' so the build works from any path on a static host (S3 etc).
export default defineConfig({ base: './', plugins: [preact()] })
