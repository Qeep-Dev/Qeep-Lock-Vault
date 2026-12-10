import next from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...next,
  ...nextTs,
  { ignores: ['.next/**', '.next-*/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', 'next-env.d.ts'] },
  {
    // Links into / and /demo/* must load the shared landing/demo document, so they are plain anchors on purpose.
    rules: { '@next/next/no-html-link-for-pages': 'off' },
  },
  {
    // Live code never depends on the demo simulation (src/vault/types.ts).
    files: ['src/vault/**', 'src/components/live/**', 'src/app/(pages)/app/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@/demo/*', '**/demo/*'], message: 'Live code must not import the demo simulation.' }] }] },
  },
  {
    // Runtime modules ported line by line from the approved prototype (qeep-v2x1.html).
    files: ['src/demo/runtime.js', 'src/demo/mascot3d.js', 'src/demo/templates.js'],
    rules: { 'no-unused-vars': 'off', '@typescript-eslint/no-unused-vars': 'off', 'no-empty': 'off', '@typescript-eslint/no-this-alias': 'off', '@typescript-eslint/no-unused-expressions': 'off', 'no-undef': 'error' },
    languageOptions: { globals: { window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly', history: 'readonly', getComputedStyle: 'readonly', requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', performance: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', ResizeObserver: 'readonly', IntersectionObserver: 'readonly', CustomEvent: 'readonly', Uint8Array: 'readonly', console: 'readonly', process: 'readonly' } },
  },
];
export default config;
