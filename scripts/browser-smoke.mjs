/**
 * Drives the verdict console with a real headless browser (Playwright) and
 * proves the money-shot transition end to end: exposed -> remediate ->
 * declared-green / persistence-red -> evidence path renders. Screenshots
 * land in docs/screenshots/ (used in the README and demo video).
 *
 * Run against a PRODUCTION build (`npm run build && npx next start -p 3001`)
 * for real numbers -- `npm run dev`'s on-demand compilation adds tens of
 * seconds to first-hit timings that have nothing to do with the product
 * (confirmed live: same flow, same data, 2.1s page load / 155ms remediate
 * transition in production vs. 20-46s in dev on first hit).
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = join(__dirname, '..', 'docs', 'screenshots');
const BASE_URL = process.env.SMOKE_BASE_URL ?? 'http://localhost:3001';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + err.message));

  const t0 = Date.now();
  console.log(`Navigating to ${BASE_URL} ...`);
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=/EXPOSED —/', { timeout: 30000 });
  console.log(`Exposure list rendered after ${Date.now() - t0}ms`);

  await page.screenshot({ path: join(SCREENSHOT_DIR, '01-exposed-pre-remediation.png'), fullPage: true });

  const exposedHeader = await page.locator('text=/EXPOSED —/').first().textContent().catch(() => null);
  console.log('Exposed header text:', exposedHeader);

  const rowCount = await page.locator('main button:has-text("view evidence")').count();
  console.log('Exposed service rows found:', rowCount);

  await page.locator('main button:has-text("view evidence")').first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '02-evidence-panel.png'), fullPage: true });

  const evidenceText = await page.locator('aside').last().textContent();
  console.log('Evidence panel text (first 300 chars):', evidenceText?.slice(0, 300));

  const t1 = Date.now();
  await page.locator('button:has-text("Run remediation")').click();
  await page.waitForSelector('text=/npm uninstall: clean/', { timeout: 30000 });
  console.log(`Remediation transition completed after ${Date.now() - t1}ms`);
  await page.waitForTimeout(500);

  await page.screenshot({ path: join(SCREENSHOT_DIR, '03-money-shot.png'), fullPage: true });

  const bannerText = await page.locator('main').first().textContent();
  console.log('Includes "still reachable":', bannerText?.includes('still reachable'));
  console.log('Includes "checkout-api":', bannerText?.includes('checkout-api'));
  console.log('Includes "internal-cli":', bannerText?.includes('internal-cli'));
  console.log('Includes "billing-worker":', bannerText?.includes('billing-worker'));

  const stillReachableRow = page.locator('button:has-text("checkout-api")').first();
  await stillReachableRow.click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '04-persistence-evidence.png'), fullPage: true });
  const finalEvidence = await page.locator('aside').last().textContent();
  console.log('Final evidence panel text:', finalEvidence?.slice(0, 500));

  console.log('\nConsole errors captured:', consoleErrors.length);
  for (const e of consoleErrors) console.log('  ', e);

  await browser.close();
  if (consoleErrors.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('BROWSER SMOKE TEST FAILED:', err);
  process.exit(1);
});
