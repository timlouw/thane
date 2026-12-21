import fs from 'node:fs';
import type { Plugin } from '../../bundler.js';
import { PLUGIN_NAME } from '../../utils/index.js';
import { KEYFRAME_SCOPING, transformCss } from '../minification/css-transform.js';
import type { SelectorMap } from '../minification/selector-minifier.js';
import { trackHotInput, type HotState } from '../component-precompiler/hot-modules.js';

const NAME = PLUGIN_NAME.GLOBAL_CSS_BUNDLER;

export interface GlobalCSSBundlerOptions {
  /** Whether to minify CSS (default: false) */
  minify?: boolean;
  /**
   * The build's selector plan, read per file (it is made in onStart, after this plugin is
   * created). Class selectors are renamed only in the stylesheets the plan itself read, so a
   * stylesheet imported from a package is never renamed in.
   */
  selectorMap?: () => SelectorMap | undefined;
  /** `thane dev`: a changed stylesheet is recorded, and the modules that import it run again (see hot-modules.ts) */
  hot?: HotState | undefined;
}

export const GlobalCSSBundlerPlugin = (options: GlobalCSSBundlerOptions = {}): Plugin => ({
  name: NAME,
  setup(build) {
    const shouldMinify = options.minify ?? false;

    build.onLoad({ filter: /\.css$/ }, async (args) => {
      try {
        const selectorMap = options.selectorMap?.();
        let keyframes = false;
        const text = await fs.promises.readFile(args.path, 'utf8');
        if (options.hot) trackHotInput(options.hot, args.path, text);
        const cssContent = transformCss(text, {
          minify: shouldMinify,
          selectorMap: selectorMap?.hasStylesheet(args.path) ? selectorMap : undefined,
          file: args.path,
          onKeyframes: () => (keyframes = true),
        });
        return {
          contents: `${keyframes ? KEYFRAME_SCOPING : ''}export default ${JSON.stringify(cssContent)};`,
          loader: 'ts',
        };
      } catch (error) {
        // An error of the build: an app whose stylesheet could not be read is not the app without its styles
        const reason = error instanceof Error ? error.message : String(error);
        return { errors: [{ text: `The stylesheet ${args.path} could not be read: ${reason}`, pluginName: NAME }] };
      }
    });
  },
});
