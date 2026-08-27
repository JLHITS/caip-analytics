/**
 * Maintenance splash flag.
 *
 * Set `SPLASH_SCREEN=enabled` in Vercel (Project → Settings → Environment
 * Variables) and redeploy to take the national Demand & Capacity tool offline
 * behind a maintenance page. Any other value — including the variable being
 * absent — leaves the tool running normally, so a missing variable can never
 * take the feature down by accident.
 *
 * The value is baked in at build time by `vite.config.js`, which reads the
 * unprefixed `SPLASH_SCREEN` (or `VITE_SPLASH_SCREEN`) from the build
 * environment. Flipping it therefore requires a redeploy, which is how Vercel
 * env var changes propagate anyway.
 */

const ENABLED_VALUES = new Set(['enabled', 'enable', 'on', 'true', '1', 'yes']);

const RAW_FLAG = typeof __SPLASH_SCREEN__ === 'string' ? __SPLASH_SCREEN__ : '';

/** True when the national data tool should be replaced by the splash screen. */
export const isNationalMaintenance = () => (
  ENABLED_VALUES.has(RAW_FLAG.trim().toLowerCase())
);

export default isNationalMaintenance;
