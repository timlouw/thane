/**
 * CLI Types for WCF Build Tool
 */

/**
 * CLI command options parsed from arguments
 */
export interface CLIOptions {
  /** The command to run */
  command: 'build' | 'dev' | 'serve';
  /** Production mode */
  prod: boolean;
  /** Enable gzip compression */
  gzip: boolean;
  /** Application name */
  app: string;
  /** Custom entry point */
  entry?: string;
  /** Output directory */
  outDir?: string;
  /** Assets directory */
  assetsDir?: string;
  /** HTML template path */
  htmlTemplate?: string;
  /** Start dev server */
  serve: boolean;
  /** Debug tap - write intermediate files */
  debugTap: boolean;
}
