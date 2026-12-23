/**
 * The one Bun this Thane builds with (`engines.bun`): the tests run on it, its types are its own, a project
 * `thane init` writes names it, and a command that builds starts on no other.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bunProblem, bunVersion, packageRoot, thaneVersion } from './own-package.js';

const own = JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8'));

describe('the Bun of this Thane', () => {
  test('is one exact version, the one these tests run on', () => {
    // On another Bun this fails: "Moving to another Bun" in docs/contributing/setup.md says what comes first
    expect(bunVersion()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Bun.version).toBe(bunVersion());
  });

  test('is the one its types are installed for', () => {
    expect(own.devDependencies['@types/bun']).toBe(bunVersion());
  });

  test('is no problem, and an older or a newer one is, with the way to each', () => {
    expect(bunProblem(bunVersion())).toBeNull();
    for (const other of ['1.4.4', '1.5.1', '1.10.0']) {
      const problem = bunProblem(other)!;
      expect(problem).toStartWith(`Thane ${thaneVersion()} builds with Bun ${bunVersion()}, and this is Bun ${other}.`);
      expect(problem).toContain(`bash -s "bun-v${bunVersion()}"`);
      expect(problem).toContain(`-Version ${bunVersion()}`);
      // A later Thane is the way out for a later Bun only
      expect(problem.includes('bun update --latest thane')).toBe(other !== '1.4.4');
    }
  });

  test('is asked for where the CLI runs under Node', () => {
    const problem = bunProblem(undefined)!;
    expect(problem).toContain('and this is not Bun.');
    expect(problem).not.toContain('bun update');
  });
});
