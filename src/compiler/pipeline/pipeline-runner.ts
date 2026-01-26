import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, OnLoadArgs, OnLoadResult, PluginBuild } from 'esbuild';
import type { PipelineConfig, PluginToggles } from './pipeline-config.js';
import { getEnabledPlugins, PLUGIN_ORDER } from './pipeline-config.js';
import { logger } from '../utils/logger.js';

const RUNNER_NAME = 'pipeline-runner';

export type TransformFn = (source: string, filePath: string, config: PipelineConfig) => Promise<string | null> | string | null;

export interface PipelinePlugin {
  name: keyof PluginToggles;
  transform: TransformFn;
  filter: RegExp;
  parallel?: boolean;
}

export interface DebugTapOutput {
  plugin: keyof PluginToggles;
  filePath: string;
  inputHash: string;
  outputHash: string;
  transformedCode: string;
  timestamp: number;
}

function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

async function writeDebugTap(config: PipelineConfig, plugin: keyof PluginToggles, filePath: string, inputCode: string, outputCode: string, stepIndex: number): Promise<void> {
  if (!config.debugTap.enabled) return;

  // Check if we should tap this plugin
  const shouldTap = config.debugTap.plugins.length === 0 || config.debugTap.plugins.includes(plugin);

  if (!shouldTap) return;

  const outputDir = config.debugTap.outputDir;
  const fileName = path.basename(filePath, path.extname(filePath));
  const ext = path.extname(filePath);

  // Create output directory
  await fs.promises.mkdir(outputDir, { recursive: true });

  // Write output file: {step}-{pluginName}-{filename}.{ext}
  const outputFileName = `${String(stepIndex).padStart(2, '0')}-${plugin}-${fileName}${ext}`;
  const outputPath = path.join(outputDir, outputFileName);

  await fs.promises.writeFile(outputPath, outputCode, 'utf-8');

  // Log if code changed
  const inputHash = simpleHash(inputCode);
  const outputHash = simpleHash(outputCode);

  if (inputHash !== outputHash) {
    logger.info(RUNNER_NAME, `[debug-tap] ${plugin}: ${fileName}`, `${inputHash} → ${outputHash}`);
  }
}

const pluginRegistry = new Map<keyof PluginToggles, PipelinePlugin>();

export function registerPipelinePlugin(plugin: PipelinePlugin): void {
  pluginRegistry.set(plugin.name, plugin);
}

export function getRegisteredPlugins(): PipelinePlugin[] {
  return PLUGIN_ORDER.filter((name) => pluginRegistry.has(name)).map((name) => pluginRegistry.get(name)!);
}

export function createPipelineRunner(config: PipelineConfig): Plugin {
  const enabledPlugins = getEnabledPlugins(config);

  return {
    name: 'wcf-pipeline-runner',
    setup(build: PluginBuild) {
      build.onLoad({ filter: /\.tsx?$/ }, async (args: OnLoadArgs): Promise<OnLoadResult | null> => {
        if (args.path.includes('node_modules')) {
          return null;
        }

        let source: string;
        try {
          source = await fs.promises.readFile(args.path, 'utf-8');
        } catch (err) {
          return null;
        }

        let currentCode = source;
        let stepIndex = 0;

        for (const pluginName of enabledPlugins) {
          const plugin = pluginRegistry.get(pluginName);

          if (!plugin || !plugin.filter.test(args.path)) {
            continue;
          }

          try {
            const inputCode = currentCode;
            const result = await plugin.transform(currentCode, args.path, config);

            if (result !== null) {
              currentCode = result;

              await writeDebugTap(config, pluginName, args.path, inputCode, currentCode, stepIndex);

              stepIndex++;
            }
          } catch (err) {
            const error = err instanceof Error ? err : new Error(String(err));
            logger.error(pluginName, `Error processing ${args.path}`, error);
            throw err;
          }
        }

        if (currentCode !== source) {
          return {
            contents: currentCode,
            loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts',
          };
        }

        return null;
      });
    },
  };
}

export async function runPluginTransform(pluginName: keyof PluginToggles, source: string, filePath: string, config: PipelineConfig): Promise<string | null> {
  const plugin = pluginRegistry.get(pluginName);

  if (!plugin) {
    throw new Error(`Plugin '${pluginName}' not registered`);
  }

  if (!plugin.filter.test(filePath)) {
    return null;
  }

  return plugin.transform(source, filePath, config);
}

export async function runFullPipeline(source: string, filePath: string, config: PipelineConfig): Promise<string> {
  const enabledPlugins = getEnabledPlugins(config);
  let currentCode = source;

  for (const pluginName of enabledPlugins) {
    const plugin = pluginRegistry.get(pluginName);

    if (!plugin || !plugin.filter.test(filePath)) {
      continue;
    }

    const result = await plugin.transform(currentCode, filePath, config);

    if (result !== null) {
      currentCode = result;
    }
  }

  return currentCode;
}
