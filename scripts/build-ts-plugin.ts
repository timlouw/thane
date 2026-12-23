/**
 * Bundle the TypeScript plugin (src/ts-plugin) into one CommonJS file, dist/ts-plugin/index.cjs.
 *
 * tsserver loads a plugin with require(), and the module it gets must be the plugin's init function.
 * TypeScript itself stays external: the plugin is handed the TypeScript that tsserver runs on, and the
 * rewrite parses with whichever one resolves.
 */
import { resolve } from 'node:path';
import { bundle } from '../src/compiler/bundler.ts';

const root = resolve(import.meta.dir, '..');

await bundle({
  entryPoints: [resolve(root, 'src/ts-plugin/index.ts')],
  outdir: resolve(root, 'dist/ts-plugin'),
  entryName: '[name].cjs',
  platform: 'node',
  format: 'cjs',
  external: ['typescript'],
  // The default export is the module itself, as tsserver expects
  footer: 'module.exports = module.exports.default;',
});
