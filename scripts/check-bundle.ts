import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');
const MAX_INITIAL_JS_GZIP_KIB = 500;

interface AssetMeasurement {
  readonly kind: 'js' | 'css';
  readonly href: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
  readonly gzipKiB: number;
}

function extractTagAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1]?.toLowerCase();
    if (!key) {
      continue;
    }
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.set(key, val);
  }
  return attrs;
}

function resolveDistAssetPath(assetRef: string): string {
  const cleanRef = assetRef.split('#')[0]?.split('?')[0] ?? assetRef;
  const normalized = cleanRef.replace(/^\/+/, '');
  return path.join(DIST_DIR, normalized);
}

function measureAsset(kind: 'js' | 'css', href: string): AssetMeasurement {
  const assetPath = resolveDistAssetPath(href);
  if (!fs.existsSync(assetPath)) {
    throw new Error(`Referenced ${kind.toUpperCase()} asset not found at ${assetPath} (href="${href}")`);
  }
  const buffer = fs.readFileSync(assetPath);
  const gzipped = zlib.gzipSync(buffer, { level: 9 });
  return {
    kind,
    href,
    rawBytes: buffer.byteLength,
    gzipBytes: gzipped.byteLength,
    gzipKiB: Number((gzipped.byteLength / 1024).toFixed(2)),
  };
}

function main(): void {
  if (!fs.existsSync(INDEX_HTML_PATH)) {
    console.error(`[E3] Missing ${INDEX_HTML_PATH}. Run "npm run build" before "npm run check:bundle".`);
    process.exit(1);
  }

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const scriptSrcs = new Set<string>();
  const stylesheetHrefs = new Set<string>();

  const scriptRegex = /<script\b[^>]*>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(html)) !== null) {
    const attrs = extractTagAttributes(scriptMatch[0]);
    if (attrs.get('type') === 'module' && attrs.has('src')) {
      const src = attrs.get('src')!;
      if (src.length > 0) {
        scriptSrcs.add(src);
      }
    }
  }

  const linkRegex = /<link\b[^>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null) {
    const attrs = extractTagAttributes(linkMatch[0]);
    const relTokens = (attrs.get('rel') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);
    if (relTokens.includes('stylesheet') && attrs.has('href')) {
      const href = attrs.get('href')!;
      if (href.length > 0) {
        stylesheetHrefs.add(href);
      }
    }
  }

  if (scriptSrcs.size === 0) {
    console.error('[E3] No initial <script type="module" src="..."> tags found in dist/index.html.');
    process.exit(1);
  }

  const measurements: AssetMeasurement[] = [
    ...[...scriptSrcs].map((src) => measureAsset('js', src)),
    ...[...stylesheetHrefs].map((href) => measureAsset('css', href)),
  ];

  let totalInitialJsRawBytes = 0;
  let totalInitialJsGzipBytes = 0;
  let totalInitialCssRawBytes = 0;
  let totalInitialCssGzipBytes = 0;

  console.log('=== RESILIA Production Bundle Audit (E3) ===');
  console.log(`Source: ${INDEX_HTML_PATH}`);
  for (const asset of measurements) {
    console.log(
      `  [${asset.kind.toUpperCase()}] ${asset.href} -> raw=${asset.rawBytes} B (${(asset.rawBytes / 1024).toFixed(2)} KiB), ` +
        `gzip=${asset.gzipBytes} B (${asset.gzipKiB.toFixed(2)} KiB)`,
    );
    if (asset.kind === 'js') {
      totalInitialJsRawBytes += asset.rawBytes;
      totalInitialJsGzipBytes += asset.gzipBytes;
    } else {
      totalInitialCssRawBytes += asset.rawBytes;
      totalInitialCssGzipBytes += asset.gzipBytes;
    }
  }

  const initialJsGzipKiB = totalInitialJsGzipBytes / 1024;
  const initialCssGzipKiB = totalInitialCssGzipBytes / 1024;
  const totalInitialGzipBytes = totalInitialJsGzipBytes + totalInitialCssGzipBytes;

  console.log(
    `Initial JS total: raw=${totalInitialJsRawBytes} B, gzip=${totalInitialJsGzipBytes} B (${initialJsGzipKiB.toFixed(2)} KiB / ${MAX_INITIAL_JS_GZIP_KIB} KiB max)`,
  );
  console.log(
    `Initial CSS total: raw=${totalInitialCssRawBytes} B, gzip=${totalInitialCssGzipBytes} B (${initialCssGzipKiB.toFixed(2)} KiB)`,
  );
  console.log(
    `Combined initial assets gzip: ${totalInitialGzipBytes} B (${(totalInitialGzipBytes / 1024).toFixed(2)} KiB)`,
  );

  if (initialJsGzipKiB > MAX_INITIAL_JS_GZIP_KIB) {
    console.error(
      `[E3] FAILED: Initial JS gzip size (${initialJsGzipKiB.toFixed(2)} KiB) exceeds ${MAX_INITIAL_JS_GZIP_KIB} KiB.`,
    );
    process.exit(1);
  }

  console.log(
    `[E3] PASSED: Initial JS gzip size (${initialJsGzipKiB.toFixed(2)} KiB) <= ${MAX_INITIAL_JS_GZIP_KIB} KiB.`,
  );
}

main();
