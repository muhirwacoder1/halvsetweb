import fs from 'node:fs';
import path from 'node:path';

// Package the actual Expo web build for local review without a running server.
const root = path.resolve(import.meta.dirname, '..');
let html = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');
const scriptTag = html.match(/<script src="([^"]+)" defer><\/script>/);
if (!scriptTag) throw new Error('Build the web app before packaging its preview.');
let source = fs.readFileSync(path.join(root, 'dist', scriptTag[1]), 'utf8');
for (const asset of fs.readdirSync(path.join(root, 'dist/assets/assets/fonts'))) {
  const uri = `/assets/assets/fonts/${asset}`;
  const encoded = fs.readFileSync(path.join(root, 'dist', uri)).toString('base64');
  source = source.replaceAll(uri, `data:font/ttf;base64,${encoded}`);
}
html = html.replace(scriptTag[0], () => `<script>${source.replaceAll('</script', '<\\/script')}</script>`);
fs.writeFileSync(path.join(root, 'zono-preview.html'), html);
console.log('Created zono-preview.html from the Expo web build.');
