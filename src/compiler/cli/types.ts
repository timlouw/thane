export interface CLIOptions {
  command: 'build' | 'dev' | 'serve';
  prod: boolean;
  gzip: boolean;
  app: string;
  entry?: string;
  outDir?: string;
  assetsDir?: string;
  htmlTemplate?: string;
  serve: boolean;
  debugTap: boolean;
}
