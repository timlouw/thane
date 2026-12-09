/**
 * Where the system's Chrome is. The official benchmark measures on Chrome, so every tool in this folder uses the
 * same binary: `BENCH_CHROME` in the environment, or the usual place of an installed Chrome.
 */
import { existsSync } from 'node:fs';

export function defaultChromePath(): string | undefined {
  if (process.env['BENCH_CHROME']) return process.env['BENCH_CHROME'];
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/snap/bin/chromium'];
  return candidates.find((p) => existsSync(p));
}
