import type { Application, Environment } from './types.js';

export const environment: Environment = (process.argv[2] as Environment) ?? 'dev';
export const application: Application = (process.argv[3] as Application) ?? 'client';
export const serve: boolean = process.argv.includes('serve');
export const useGzip: boolean = process.argv.includes('gzip');
export const isProd: boolean = environment === 'prod';

export const debugTap: boolean = process.argv.includes('--debug-tap');
export const debugTapDir: string = './debug-output';

const cliEntry = process.env['WCF_ENTRY'];
const cliOutDir = process.env['WCF_OUT_DIR'];
const cliAssetsDir = process.env['WCF_ASSETS_DIR'];
const cliHtmlTemplate = process.env['WCF_HTML_TEMPLATE'];

const indexHTMLFileName = 'index.html';

export const distDir = cliOutDir ?? `./dist/${application}`;
export const assetsInputDir = cliAssetsDir ?? `./apps/${application}/assets`;
export const assetsOutputDir = `${distDir}/assets`;
export const inputHTMLFilePath = cliHtmlTemplate ?? `./apps/${indexHTMLFileName}`;
export const outputHTMLFilePath = `${distDir}/${indexHTMLFileName}`;

export const entryPoints: string[] = cliEntry ? [cliEntry] : [`./apps/${application}/main.ts`];
