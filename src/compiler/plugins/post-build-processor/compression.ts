/**
 * Post-Build Processor — Compression utilities
 */

import { readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { brotliCompress, constants as zlibConstants } from 'node:zlib';
import { promisify } from 'node:util';
import { consoleColors } from '../../utils/index.js';

const brotliCompressAsync = promisify(brotliCompress);

/** Compress `content` the way both the `.gz`/`.br` files and the dev server's responses are compressed. */
export const compress = async (
  content: Uint8Array<ArrayBuffer>,
  encoding: 'br' | 'gzip',
  isProd?: boolean,
): Promise<Uint8Array<ArrayBuffer>> => {
  // Gzip compression using Bun's native API
  if (encoding === 'gzip') return Bun.gzipSync(content, { level: 9 });

  // Brotli compression using node:zlib (Bun doesn't have a native brotli API yet)
  return brotliCompressAsync(content, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      [zlibConstants.BROTLI_PARAM_QUALITY]: isProd ? 11 : 4,
      [zlibConstants.BROTLI_PARAM_LGWIN]: 24,
      [zlibConstants.BROTLI_PARAM_LGBLOCK]: 0,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: content.length,
    },
  });
};

/** What a text file is called by: an image, a video and a woff font are compressed formats already */
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml']);

/** Writes a `.gz` and a `.br` file beside each file of the output that they make smaller */
export const gzipDistFiles = async (distDir: string, isProd?: boolean): Promise<void> => {
  console.info(consoleColors.blue, 'Compressing files with gzip and brotli...');
  for (const entry of await readdir(distDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !COMPRESSIBLE.has(extname(entry.name).toLowerCase())) continue;
    const file = join(entry.parentPath, entry.name);
    const content = await Bun.file(file).bytes();
    await Bun.write(`${file}.gz`, await compress(content, 'gzip', isProd));
    await Bun.write(`${file}.br`, await compress(content, 'br', isProd));
  }
  console.info(consoleColors.green, 'Compression complete');
};
