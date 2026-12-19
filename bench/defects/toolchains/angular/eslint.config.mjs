// The Angular arm's lint: angular-eslint's recommended rules for TypeScript and for templates, inline templates
// included, as `ng add angular-eslint` sets them up (without ESLint's and typescript-eslint's own recommended rules:
// each arm's lint is its framework's rules).
import { defineConfig } from 'eslint/config';
import angular from 'angular-eslint';

export default defineConfig([
  { files: ['src/**/*.ts'], extends: [angular.configs.tsRecommended], processor: angular.processInlineTemplates },
  { files: ['src/**/*.html'], extends: [angular.configs.templateRecommended] },
]);
