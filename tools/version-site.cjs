// Refresh local script and stylesheet URLs without changing the editor's offline cache keys.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const site = path.resolve(__dirname, '../site');
const index = path.join(site, 'index.html');

function versionAssets(html) {
  return html.replace(/(src|href)="([\w.-]+\.(?:css|js))(?:\?v=[\w.-]+)?"/g, (_, attr, name) => {
    const data = fs.readFileSync(path.join(site, name));
    const version = createHash('sha256').update(data).digest('hex').slice(0, 12);
    return `${attr}="${name}?v=${version}"`;
  });
}

if (require.main === module) {
  const html = fs.readFileSync(index, 'utf8');
  const updated = versionAssets(html);
  if (updated !== html) fs.writeFileSync(index, updated);
}

module.exports = { versionAssets };
