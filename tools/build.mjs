import * as esbuild from 'esbuild';
import { mkdir, copyFile, readFile } from 'node:fs/promises';
await mkdir('dist', { recursive: true });
// Bundled libraries keep their license notice in main.js, as their licenses require.
const yamlLicense = (await readFile('node_modules/js-yaml/LICENSE', 'utf8')).trim().split(/\r?\n/).map(line => ` * ${line}`.trimEnd()).join('\n');
const banner = `/*!\n * THEJAZ Planner includes js-yaml (https://github.com/nodeca/js-yaml):\n *\n${yamlLicense}\n */`;
const options = {
  entryPoints: ['src/main.ts'], bundle: true, external: ['obsidian'],
  format: 'cjs', platform: 'browser', target: 'es2022', outfile: 'dist/main.js',
  minify: !process.argv.includes('--watch'), sourcemap: false,
  banner: { js: banner },
  logLevel: 'info'
};
for (const file of ['manifest.json', 'styles.css']) await copyFile(file, `dist/${file}`);
if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else await esbuild.build(options);
