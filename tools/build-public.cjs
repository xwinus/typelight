// Build the static sales site with a demo-only entry point. The development editor stays local.
const fs = require('node:fs');
const path = require('node:path');
const { versionAssets } = require('./version-site.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build/public');

function publicEditor(html) {
  if (!html.includes('<html lang="en">') || !html.includes("root.hasAttribute('data-public-demo')")) {
    throw Error('Cannot identify the public demo entry point');
  }
  return html.replace('<html lang="en">', '<html lang="en" data-public-demo>')
    .replace('<link rel="manifest" href="manifest.webmanifest">', '');
}

function build() {
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const app = publicEditor(read('index.html'));
  const landing = versionAssets(read('site/index.html')).replaceAll('../index.html#', '../demo.html#');
  fs.mkdirSync(path.join(output, 'site'), { recursive: true });
  const assets = ['editor', 'fonts', 'sounds', 'textures', 'apple-touch-icon.png', 'logo.svg',
    'logo-mark.svg', 'LICENSE', 'site/assets/img', 'site/assets/fonts', 'site/assets/sounds/preview.mp3'];
  for (const name of fs.readdirSync(path.join(root, 'site'))) {
    if (/^[\w-]+\.(js|css)$/.test(name)) assets.push('site/' + name);
  }
  for (const name of assets) {
    fs.cpSync(path.join(root, name), path.join(output, name), { recursive: true });
  }
  fs.writeFileSync(path.join(output, 'site/index.html'), landing);
  fs.writeFileSync(path.join(output, 'demo.html'), app);
  fs.writeFileSync(path.join(output, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Typelight</title>
<meta http-equiv="refresh" content="0;url=site/"><a href="site/">Typelight</a></html>\n`);
}

if (require.main === module) build();
module.exports = { publicEditor };
