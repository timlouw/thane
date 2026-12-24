/**
 * Post-Build Processor — Console reporting utilities
 */

import fs from 'node:fs';
import path from 'node:path';
import { ansi, consoleColors } from '../../utils/index.js';

const getSizeColor = (sizeInBytes: number, maxSize: number): string => {
  const ratio = sizeInBytes / maxSize;
  if (ratio < 0.33) return ansi.green;
  if (ratio < 0.66) return ansi.yellow;
  if (ratio < 0.85) return ansi.orange;
  return ansi.red;
};

const kilobytes = (bytes: number): string => `${(bytes / 1024).toFixed(2)} KB`;

/** Prints the size of each output file named, with the sizes of its `.gz` and `.br` copies, and the totals */
export const printSizes = (fileNames: string[], outDir: string, useGzip: boolean): void => {
  const sizeOf = (name: string): number | undefined =>
    fs.statSync(path.join(outDir, name), { throwIfNoEntry: false })?.size;
  const sizes = fileNames.map((name) => ({
    name,
    raw: sizeOf(name) ?? 0,
    gzip: useGzip ? sizeOf(`${name}.gz`) : undefined,
    brotli: useGzip ? sizeOf(`${name}.br`) : undefined,
  }));
  const largest = Math.max(...sizes.map(({ raw }) => raw));
  const { cyan, green, reset } = ansi;

  for (const { name, raw, gzip, brotli } of sizes) {
    let line = `${cyan}${name}${reset}  ${getSizeColor(raw, largest)}Size: ${kilobytes(raw)}${reset}`;
    if (gzip !== undefined) {
      const smaller = brotli === undefined ? '' : `, br: ${kilobytes(brotli)}`;
      line += ` ${green}(gzip: ${kilobytes(gzip)}${smaller})${reset}`;
    }
    console.info(line);
  }

  const total = (label: string, key: 'raw' | 'gzip' | 'brotli'): void => {
    const bytes = sizes.reduce((sum, size) => sum + (size[key] ?? 0), 0);
    console.info(consoleColors.green, `=== TOTAL ${label}: ${bytes.toFixed(2)} B (${kilobytes(bytes)}) ===`);
  };
  total('BUNDLE SIZE', 'raw');
  if (useGzip) {
    total('GZIPPED', 'gzip');
    total('BROTLI', 'brotli');
  }
  console.info('');
};
