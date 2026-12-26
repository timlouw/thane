/**
 * Writes skills/thane/SKILL.md, the guide for coding agents as a skill: `npx skills add thanejs/thane` puts it into
 * a project whether or not Thane is installed there yet. Its text is AGENTS.md, under the name and the description
 * that say when to read it.
 *
 *   bun scripts/skill.ts
 *
 * The unit suite compares the two (src/compiler/testing/agents-guide.test.ts).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const skill = join(root, 'skills', 'thane', 'SKILL.md');

const text = `---
name: thane
description: How to start, write, check and run an app in Thane, the TypeScript UI framework (the packages \`thane\` and \`thane/router\`). Read it whole before you write or change Thane code.
---

This is the installed package's \`AGENTS.md\`, word for word: there is no need to read that one too.

${readFileSync(join(root, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n')}`;

mkdirSync(dirname(skill), { recursive: true });
writeFileSync(skill, text);
