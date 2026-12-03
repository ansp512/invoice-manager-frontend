/**
 * Which app this build is. Fixed at build time (`vite --mode demo`), so the bundle for one mode
 * doesn't contain the other: the demo has no backend client or address, and the live app has no
 * mock data, sample PDFs or demo-only UI. vite.config.ts enforces the matching env settings.
 */
export const isDemo = import.meta.env.MODE === 'demo';

/** Where visitors to the demo can read the code. */
export const repoUrl = (import.meta.env.VITE_REPO_URL as string | undefined) ?? '';
