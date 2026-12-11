import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = 'https://download.wireguard.com/windows-client';
const FALLBACK_FILENAME = 'wireguard-amd64-0.5.3.msi';
const OUT_DIR = path.resolve(__dirname, '../resources/wireguard');
const OUT_FILE = path.join(OUT_DIR, 'wireguard-amd64.msi');

async function resolveLatestMsiFilename() {
  try {
    const res = await fetch(`${BASE_URL}/latest.sig`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const match = text.match(/\b(wireguard-amd64-[\d.]+\.msi)\b/i);
    if (match && match[1]) {
      return match[1];
    }
  } catch (err) {
    console.warn(`[fetch-wireguard-msi] Could not resolve latest.sig (${err instanceof Error ? err.message : String(err)}); using fallback ${FALLBACK_FILENAME}`);
  }
  return FALLBACK_FILENAME;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (fs.existsSync(OUT_FILE) && fs.statSync(OUT_FILE).size > 500_000) {
    console.log(`[fetch-wireguard-msi] Using cached MSI: ${OUT_FILE}`);
    return;
  }

  const filename = await resolveLatestMsiFilename();
  const url = `${BASE_URL}/${filename}`;
  console.log(`[fetch-wireguard-msi] Downloading ${url} ...`);

  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500_000) {
    throw new Error(`Downloaded MSI is unexpectedly small (${buf.length} bytes)`);
  }

  const tmpFile = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmpFile, buf);
  fs.renameSync(tmpFile, OUT_FILE);
  console.log(`[fetch-wireguard-msi] Saved ${OUT_FILE} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('[fetch-wireguard-msi] Error:', err);
  process.exit(1);
});
