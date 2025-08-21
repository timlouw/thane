#!/usr/bin/env node
import { getMergedConfig } from "../configuration/merged-config.js";

(async () => {
  console.info(`Running Test Build...`);

  try {
    const finalConfig = await getMergedConfig();
    console.info(`fetched finalConfig...`);
    console.info(finalConfig);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();

// import { build, context, type BuildOptions } from 'esbuild';
// import { customElementUniqueIdGeneratorPlugin } from './plugins/unique-id-generator.js';
// import { tscTypeCheckingPlugin } from './plugins/tsc-type-checker.js';
// import { customHashingPlugin } from './plugins/file-hash-generator.js';
// import { blueOutput, distDir, entryPoints, environment, isProd, serve } from '../configuration/default-config.js';

// // ESBUILD CONFIGS ---------------------------------------------------------------------------------------------------------------------------------
// const SharedConfig: BuildOptions = {
//   entryPoints: entryPoints,
//   bundle: true,
//   platform: 'browser',
//   outdir: distDir,
//   logLevel: 'error',
//   splitting: true,
//   format: 'esm',
//   sourcemap: false,
//   write: false,
//   plugins: [tscTypeCheckingPlugin, customHashingPlugin, customElementUniqueIdGeneratorPlugin],
// };

// const ProdConfig: BuildOptions = {
//   minify: true,
//   ...SharedConfig,
// };

// const DevConfig: BuildOptions = {
//   minify: false,
//   ...SharedConfig,
// };

// // MAIN EXECUTION AND SERVER -------------------------------------------------------------------------------------------------------------------------------------------
// (async () => {
//   console.info(blueOutput, `Running ${environment} build...`);

//   const buildConfig = isProd ? ProdConfig : DevConfig;

//   try {
//     if (isProd && !serve) {
//       await build(buildConfig);
//     } else {
//       const ctx = await context(buildConfig);
//       await ctx.watch({}).then(() => console.info(blueOutput, 'Watching for changes...'));
//     }
//   } catch (err) {
//     console.error(err);
//     process.exit(1);
//   }
// })();

