const fs = require('fs');
const path = require('path');

const extDir = __dirname;

const chromeManifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const safariManifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.safari.json'), 'utf8'));

const BUILD_DIR = process.argv[2];
if (!BUILD_DIR) {
  console.log('Usage: node build.js <build-dir>');
  console.log('  node build.js build-chrome');
  console.log('  node build.js build-safari');
  process.exit(1);
}

const isSafari = BUILD_DIR.includes('safari');
const manifest = isSafari ? safariManifest : chromeManifest;

const outDir = path.join(extDir, '..', BUILD_DIR);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

copyDir(extDir, outDir, (name) => {
  if (name === 'manifest.json' || name === 'manifest.safari.json') return false;
  if (name === 'build.js') return false;
  if (name.startsWith('build-')) return false;
  return true;
});

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Built ${isSafari ? 'Safari' : 'Chrome'} extension at ${outDir}`);

function copyDir(src, dest, filter) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!filter(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath, filter);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
