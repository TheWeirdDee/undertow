/**
 * Drives the whole stranger's path with a real headless browser (Playwright):
 * landing page renders -> CTA lands on the console with an incident AND a
 * service pre-selected (evidence rail never empty) -> remediate -> the
 * money-shot transition renders with real evidence paths. Screenshots land
 * in docs/screenshots/ (used in the README and demo video).
 *
 * Run against a PRODUCTION build (`npm run build && npx next start -p 3001`)
 * for real numbers -- `npm run dev`'s on-demand compilation adds tens of
 * seconds to first-hit timings that have nothing to do with the product.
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

  // ---------- Landing page ----------
  console.log(`Navigating to ${BASE_URL}/ (landing) ...`);
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  const headline = await page.locator('h1').first().textContent();
  console.log('Landing headline:', headline?.trim());
  const navLinks = await page.locator('header nav a').count();
  console.log('Navbar links found:', navLinks);
  const moneyShotStatic = await page.locator('text=/still reachable/').first().textContent();
  console.log('Landing static money-shot line:', moneyShotStatic?.trim());
  const howToSteps = await page.locator('ol li').count();
  console.log('Landing "how to read" steps found:', howToSteps);
  const footerLinks = await page.locator('footer a').count();
  console.log('Footer links found:', footerLinks);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '00-landing.png'), fullPage: true });

  // ---------- FAQ and docs pages ----------
  await page.goto(`${BASE_URL}/faq`, { waitUntil: 'networkidle' });
  const faqCount = await page.locator('details').count();
  console.log('FAQ entries found:', faqCount);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '00b-faq.png'), fullPage: true });

  await page.goto(`${BASE_URL}/docs`, { waitUntil: 'networkidle' });
  const docsSections = await page.locator('main section').count();
  console.log('Docs sections found:', docsSections);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '00c-docs.png'), fullPage: true });

  // ---------- back to landing, CTA -> console, pre-selected ----------
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  const t0 = Date.now();
  await page.locator('a:has-text("See it on a live incident")').first().click();
  await page.waitForURL(/\/console/);
  await page.waitForSelector('text=/EXPOSED —/', { timeout: 30000 });
  console.log(`CTA -> console rendered after ${Date.now() - t0}ms`);

  const selectedIncidentHeading = await page.locator('h1').first().textContent();
  console.log('Pre-selected incident on console:', selectedIncidentHeading?.trim());

  const evidencePanelText = await page.locator('aside').last().textContent();
  const evidencePreSelected = !evidencePanelText?.includes('Select a service to see the traversal');
  console.log('Evidence rail pre-selected (not empty) on load:', evidencePreSelected);

  const explainer = await page.locator('text=/ordinary blast radius/').count();
  console.log('Verdict-stage explainer line present:', explainer > 0);

  await page.screenshot({ path: join(SCREENSHOT_DIR, '01-exposed-pre-remediation.png'), fullPage: true });

  const rowCount = await page.locator('main button:has-text("view evidence")').count();
  console.log('Exposed service rows found:', rowCount);

  await page.locator('main button:has-text("view evidence")').first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOT_DIR, '02-evidence-panel.png'), fullPage: true });

  // ---------- Remediate ----------
  const t1 = Date.now();
  await page.locator('button:has-text("Run remediation")').click();
  await page.waitForSelector('text=/npm uninstall: clean/', { timeout: 30000 });
  console.log(`Remediation transition completed after ${Date.now() - t1}ms`);
  await page.waitForTimeout(500);

  await page.screenshot({ path: join(SCREENSHOT_DIR, '03-money-shot.png'), fullPage: true });

  const bannerText = await page.locator('main').first().textContent();
  console.log('Includes "survived remediation" badge:', bannerText?.toLowerCase().includes('survived remediation'));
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
