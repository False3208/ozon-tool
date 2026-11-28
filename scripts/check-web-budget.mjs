import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Check total production assets, so splitting a large chunk cannot hide growth.
const assets = fileURLToPath(new URL('../dist/web/assets/', import.meta.url));
const files = readdirSync(assets, { recursive: true });
for (const [extension, limit] of [['.js', 800_000], ['.css', 250_000]]) {
  const matching = files.filter((file) => file.endsWith(extension));
  assert.ok(matching.length, `No ${extension} assets found; run npm run build first`);
  const bytes = matching.reduce((total, file) => total + statSync(path.join(assets, file)).size, 0);
  console.log(`${extension}: ${bytes.toLocaleString('en-US')} bytes / ${limit.toLocaleString('en-US')} bytes`);
  assert.ok(bytes <= limit, `${extension} production assets exceed the size budget`);
}

// The complete calculator is a separate, on-demand document, including SheetJS.
// Report its full asset budget explicitly rather than hiding it from totals.
const pricingAssets = fileURLToPath(new URL('../dist/pricing-tool/assets/', import.meta.url));
const pricingFiles = readdirSync(pricingAssets, { recursive: true });
for (const [extension, limit] of [['.js', 1_200_000], ['.css', 90_000]]) {
  const matching = pricingFiles.filter(file => file.endsWith(extension));
  assert.ok(matching.length, 'Build the full pricing workbench first');
  const bytes = matching.reduce((total, file) => total + statSync(path.join(pricingAssets, file)).size, 0);
  console.log(`pricing ${extension}: ${bytes.toLocaleString('en-US')} bytes / ${limit.toLocaleString('en-US')} bytes (loaded on demand)`);
  assert.ok(bytes <= limit, `Pricing ${extension} exceeds its resource budget`);
}
