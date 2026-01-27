export type Environment = 'dev' | 'prod';

export interface PluginToggles {
  typeCheck: boolean;
  routesPrecompiler: boolean;
  componentPrecompiler: boolean;
  reactiveBinding: boolean;
  registerComponentStripper: boolean;
  globalCssBundler: boolean;
  htmlBootstrapInjector: boolean;
  minification: boolean;
  deadCodeEliminator: boolean;
  postBuild: boolean;
}

export interface DebugTapConfig {
  enabled: boolean;
  outputDir: string;
  plugins: (keyof PluginToggles)[];
}

export interface PipelineConfig {
  environment: Environment;
  plugins: PluginToggles;
  debugTap: DebugTapConfig;
  paths: {
    entryPoints: string[];
    outDir: string;
    assetsInputDir: string;
    assetsOutputDir: string;
    inputHtmlPath: string;
    outputHtmlPath: string;
  };
  build: {
    serve: boolean;
    gzip: boolean;
    isProd: boolean;
  };
}

export const DEFAULT_PLUGIN_TOGGLES: PluginToggles = {
  typeCheck: true,
  routesPrecompiler: true,
  componentPrecompiler: true,
  reactiveBinding: true,
  registerComponentStripper: true,
  globalCssBundler: true,
  htmlBootstrapInjector: true,
  minification: true,
  deadCodeEliminator: true,
  postBuild: true,
};

export const DEV_PLUGIN_TOGGLES: PluginToggles = {
  ...DEFAULT_PLUGIN_TOGGLES,
  minification: false,
  deadCodeEliminator: false,
};

export const DEFAULT_DEBUG_TAP: DebugTapConfig = {
  enabled: false,
  outputDir: './debug-output',
  plugins: [],
};

export function createPipelineConfig(options: {
  environment: Environment;
  application?: string;
  serve?: boolean;
  gzip?: boolean;
  debugTap?: Partial<DebugTapConfig>;
  plugins?: Partial<PluginToggles>;
}): PipelineConfig {
  const { environment, application = 'client', serve = false, gzip = false, debugTap = {}, plugins = {} } = options;

  const isProd = environment === 'prod';

  // Use dev toggles in development, full toggles in production
  const basePluginToggles = isProd ? DEFAULT_PLUGIN_TOGGLES : DEV_PLUGIN_TOGGLES;

  return {
    environment,
    plugins: {
      ...basePluginToggles,
      ...plugins,
    },
    debugTap: {
      ...DEFAULT_DEBUG_TAP,
      ...debugTap,
    },
    paths: {
      entryPoints: [`./apps/${application}/main.ts`],
      outDir: `./dist/${application}`,
      assetsInputDir: `./apps/${application}/assets`,
      assetsOutputDir: `./dist/${application}/assets`,
      inputHtmlPath: './apps/index.html',
      outputHtmlPath: `./dist/${application}/index.html`,
    },
    build: {
      serve,
      gzip,
      isProd,
    },
  };
}

export const PLUGIN_ORDER: (keyof PluginToggles)[] = [
  'typeCheck',
  'routesPrecompiler',
  'componentPrecompiler',
  'reactiveBinding',
  'registerComponentStripper',
  'globalCssBundler',
  'htmlBootstrapInjector',
  'minification',
  'deadCodeEliminator',
  'postBuild',
];

export function getEnabledPlugins(config: PipelineConfig): (keyof PluginToggles)[] {
  return PLUGIN_ORDER.filter((plugin) => config.plugins[plugin]);
}
