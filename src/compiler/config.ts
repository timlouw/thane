import type { Application, Environment } from './types.js';

// ============================================================================
// Script Arguments
// ============================================================================

export const environment: Environment = (process.argv[2] as Environment) ?? 'dev';
export const application: Application = (process.argv[3] as Application) ?? 'client';
export const serve: boolean = process.argv.includes('serve');
export const useGzip: boolean = process.argv.includes('gzip');
export const isProd: boolean = environment === 'prod';

// Debug tap: write intermediate files after each plugin step
// Usage: wcf build --debug-tap
// Output: ./debug-output/{step}-{plugin}-{file}.ts
export const debugTap: boolean = process.argv.includes('--debug-tap');
export const debugTapDir: string = './debug-output';

// ============================================================================
// CLI Options (passed via environment variables from wcf CLI)
// ============================================================================

const cliEntry = process.env['WCF_ENTRY'];
const cliOutDir = process.env['WCF_OUT_DIR'];
const cliAssetsDir = process.env['WCF_ASSETS_DIR'];
const cliHtmlTemplate = process.env['WCF_HTML_TEMPLATE'];

// ============================================================================
// Paths
// ============================================================================

const indexHTMLFileName = 'index.html';

// Use CLI options if provided, otherwise fall back to convention-based paths
export const distDir = cliOutDir ?? `./dist/${application}`;
export const assetsInputDir = cliAssetsDir ?? `./apps/${application}/assets`;
export const assetsOutputDir = `${distDir}/assets`;
export const inputHTMLFilePath = cliHtmlTemplate ?? `./apps/${indexHTMLFileName}`;
export const outputHTMLFilePath = `${distDir}/${indexHTMLFileName}`;

// Entry points configuration:
// - main.ts: Bootstrap entry point (renders root component, HTML injected at build time)
// - router.ts: Optional router entry point (add for SPA navigation)
// Use just main.ts for simple apps, or both for apps with routing
export const entryPoints: string[] = cliEntry ? [cliEntry] : [`./apps/${application}/main.ts`];
