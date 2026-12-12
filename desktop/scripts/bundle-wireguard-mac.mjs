import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = path.resolve(__dirname, '../resources/wireguard-mac');
const LIB_DIR = path.join(OUT_DIR, 'lib');

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf-8', ...opts }).trim();
}

function findBinary(name, extraPaths = []) {
  const candidates = [
    ...extraPaths,
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return fs.realpathSync(p);
    }
  }
  try {
    const resolved = run('/usr/bin/which', [name]);
    if (resolved && fs.existsSync(resolved)) {
      return fs.realpathSync(resolved);
    }
  } catch {
    // ignore
  }
  throw new Error(`[bundle-wireguard-mac] Required binary not found: ${name}. Install via: brew install wireguard-tools`);
}

function getNonSystemDylibs(binaryPath) {
  const out = run('/usr/bin/otool', ['-L', binaryPath]);
  const lines = out.split('\n').slice(1);
  const deps = [];
  for (const line of lines) {
    const match = line.trim().match(/^(\S+)\s+\(compatibility/);
    if (!match) continue;
    const dep = match[1];
    if (
      dep.startsWith('/usr/lib/') ||
      dep.startsWith('/System/') ||
      dep.startsWith('@executable_path/') ||
      dep.startsWith('@loader_path/') ||
      dep.startsWith('@rpath/')
    ) {
      continue;
    }
    deps.push(dep);
  }
  return deps;
}

function bundleDylibsFor(binaryPath, isDylib, copiedLibs) {
  const deps = getNonSystemDylibs(binaryPath);
  if (deps.length === 0) return false;

  fs.mkdirSync(LIB_DIR, { recursive: true });
  for (const dep of deps) {
    const realDep = fs.existsSync(dep) ? fs.realpathSync(dep) : dep;
    const baseName = path.basename(dep);
    const targetLib = path.join(LIB_DIR, baseName);

    if (!copiedLibs.has(baseName)) {
      if (!fs.existsSync(realDep)) {
        throw new Error(`[bundle-wireguard-mac] Missing referenced dylib: ${dep}`);
      }
      fs.copyFileSync(realDep, targetLib);
      fs.chmodSync(targetLib, 0o755);
      copiedLibs.add(baseName);

      run('/usr/bin/install_name_tool', ['-id', `@loader_path/${baseName}`, targetLib]);
      bundleDylibsFor(targetLib, true, copiedLibs);
      run('/usr/bin/codesign', ['--force', '--sign', '-', targetLib]);
    }

    const newRef = isDylib ? `@loader_path/${baseName}` : `@executable_path/lib/${baseName}`;
    run('/usr/bin/install_name_tool', ['-change', dep, newRef, binaryPath]);
  }
  return true;
}

function main() {
  if (process.platform !== 'darwin') {
    console.log('[bundle-wireguard-mac] Skipping on non-macOS host.');
    return;
  }

  let brewBashPrefix = '';
  try {
    brewBashPrefix = run('brew', ['--prefix', 'bash']);
  } catch {
    // fallback to standard brew locations
  }

  const wgSrc = findBinary('wg');
  const wgQuickSrc = findBinary('wg-quick');
  const wgGoSrc = findBinary('wireguard-go');
  const bashSrc = findBinary('bash', [
    brewBashPrefix ? path.join(brewBashPrefix, 'bin/bash') : '',
    '/opt/homebrew/opt/bash/bin/bash',
    '/usr/local/opt/bash/bin/bash',
  ]);

  if (bashSrc === '/bin/bash') {
    throw new Error('[bundle-wireguard-mac] Found macOS system /bin/bash (3.2). Homebrew bash 4+ is required: brew install bash');
  }

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const copiedLibs = new Set();

  for (const [name, src] of [
    ['wg', wgSrc],
    ['wireguard-go', wgGoSrc],
    ['bash', bashSrc],
  ]) {
    const dest = path.join(OUT_DIR, name);
    fs.copyFileSync(src, dest);
    fs.chmodSync(dest, 0o755);
    const modified = bundleDylibsFor(dest, false, copiedLibs);
    if (modified) {
      run('/usr/bin/codesign', ['--force', '--sign', '-', dest]);
    }
    console.log(`[bundle-wireguard-mac] Bundled ${name} <- ${src}`);
  }

  // Copy wg-quick and rewrite its shebang to use bundled bash from PATH
  const wgQuickDest = path.join(OUT_DIR, 'wg-quick');
  let wgQuickScript = fs.readFileSync(wgQuickSrc, 'utf-8');
  wgQuickScript = wgQuickScript.replace(/^#!.*bash.*$/m, '#!/usr/bin/env bash');
  fs.writeFileSync(wgQuickDest, wgQuickScript, { encoding: 'utf-8', mode: 0o755 });
  console.log(`[bundle-wireguard-mac] Bundled wg-quick <- ${wgQuickSrc}`);

  // Smoke-test bundled binaries with minimal PATH (no Homebrew in PATH)
  const isolatedEnv = { PATH: `${OUT_DIR}:/usr/bin:/bin:/usr/sbin:/sbin` };
  console.log('[bundle-wireguard-mac] Verifying bundled binaries...');
  console.log('  bash:', run(path.join(OUT_DIR, 'bash'), ['--version'], { env: isolatedEnv }).split('\n')[0]);
  console.log('  wg:', run(path.join(OUT_DIR, 'wg'), ['--version'], { env: isolatedEnv }));
  console.log('  wireguard-go:', run(path.join(OUT_DIR, 'wireguard-go'), ['--version'], { env: isolatedEnv }));
  console.log(`[bundle-wireguard-mac] Ready in ${OUT_DIR} (${copiedLibs.size} extra dylibs)`);
}

main();
