import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'child_process';
import process from 'node:process';
import packageJson from './package.json';
import { localApi } from './scripts/lib/localApi.js';

// 1. Get the version from package.json
const version = packageJson.version;

// 2. Get the latest git commit hash (short version)
// We use try/catch in case git isn't installed or initialized
let gitCommit = '';
try {
  gitCommit = execSync('git rev-parse --short HEAD').toString().trim();
} catch {
  gitCommit = 'dev';
}

// 3. Read the maintenance splash flag. Vercel exposes plain (unprefixed) env
// vars to the build, so SPLASH_SCREEN is read here and baked in as a global
// rather than relying on Vite's VITE_ prefix. VITE_SPLASH_SCREEN also works.
const splashScreen = process.env.SPLASH_SCREEN || process.env.VITE_SPLASH_SCREEN || 'disabled';

// 4. Generate a build timestamp
const buildDate = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), ...(process.env.VITEST ? [] : [localApi()])],
  // Give link previews a title and cover even when the crawler doesn't run JS.
  build: {
    rollupOptions: { input: ['index.html', 'guides/systmone-report-maker/index.html'] },
  },
  test: {
    environment: 'jsdom',
    include: ['tests-ui/**/*.test.{js,jsx}'],
    setupFiles: ['./tests-ui/setup.js'],
    clearMocks: true,
    restoreMocks: true,
  },
  define: {
    // Define global constants that are replaced at build time
    '__APP_VERSION__': JSON.stringify(version),
    '__GIT_COMMIT__': JSON.stringify(gitCommit),
    '__BUILD_DATE__': JSON.stringify(buildDate),
    '__SPLASH_SCREEN__': JSON.stringify(splashScreen),
  },
})
