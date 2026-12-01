import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const INCLUDE_ITEMS = ['package.json', 'src', 'public', 'tests'];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function copyAndHashDir(srcDir, destDir, manifestFiles, relPrefix = '') {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      copyAndHashDir(srcPath, destPath, manifestFiles, relPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
      manifestFiles[relPath] = sha256File(destPath);
    }
  }
}

/**
 * Packages a deterministic, checksummed release artifact under releases/<version>.
 */
export function buildRelease({ version, simulateCrash = false } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const releaseVersion = version || pkg.version;
  const releaseDir = path.join(ROOT, 'releases', releaseVersion);

  fs.rmSync(releaseDir, { recursive: true, force: true });
  fs.mkdirSync(releaseDir, { recursive: true });

  const manifestFiles = {};
  for (const item of INCLUDE_ITEMS) {
    const srcPath = path.join(ROOT, item);
    const destPath = path.join(releaseDir, item);
    if (fs.statSync(srcPath).isDirectory()) {
      copyAndHashDir(srcPath, destPath, manifestFiles, item);
    } else {
      fs.copyFileSync(srcPath, destPath);
      manifestFiles[item] = sha256File(destPath);
    }
  }

  const manifest = {
    name: pkg.name,
    version: releaseVersion,
    builtAt: new Date().toISOString(),
    simulateCrash,
    files: manifestFiles,
  };
  fs.writeFileSync(path.join(releaseDir, 'release-manifest.json'), JSON.stringify(manifest, null, 2));

  return { releaseVersion, releaseDir, fileCount: Object.keys(manifestFiles).length };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const idx = process.argv.indexOf('--version');
  const version = idx !== -1 ? process.argv[idx + 1] : undefined;
  const simulateCrash = process.argv.includes('--simulate-crash');
  const result = buildRelease({ version, simulateCrash });
  console.log(JSON.stringify(result));
}
