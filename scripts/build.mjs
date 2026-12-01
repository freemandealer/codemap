import { build } from 'esbuild';
import { mkdir, copyFile, chmod, readFile } from 'node:fs/promises';
await mkdir('dist', { recursive: true });
// Each generated HTML carries its own copy of the syntax highlighter.
const viewerLicenses = await Promise.all(['lowlight/license', 'highlight.js/LICENSE', 'devlop/license'].map(async path =>
  `${path}\n${await readFile(`node_modules/${path}`, 'utf8')}`));
await build({ entryPoints: ['src/viewer/viewer.ts'], outfile: 'dist/viewer.js', bundle: true, minify: true, target: 'es2022', format: 'iife', legalComments: 'inline', banner: { js: `/*!\n${viewerLicenses.join('\n')}*/` } });
await copyFile('src/viewer/viewer.css', 'dist/viewer.css');
await build({ entryPoints: ['src/cli.ts', 'src/index.ts'], outdir: 'dist', bundle: true, platform: 'node', target: 'node22', format: 'esm', banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } });
await chmod('dist/cli.js', 0o755);
// 浏览器 evaluate 回调必须独立于 Node 转译器；避免 tsx keepNames 注入闭包外的 __name。
await build({ entryPoints: ['scripts/benchmark.ts'], outfile: 'dist/benchmark.js', bundle: true, packages: 'external', platform: 'node', target: 'node22', format: 'esm', keepNames: false });
