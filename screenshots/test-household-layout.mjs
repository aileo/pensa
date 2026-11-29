// Run with the isolated screenshot stack:
// docker compose -p pensa-issue39 -f compose.screenshots.yaml run --rm screenshots sh -c "npm ci && node test-household-layout.mjs"
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

let ready = false;
for (let attempt = 0; attempt < 180; attempt += 1) {
  try {
    if ((await fetch('http://localhost:5173/api/health')).ok) { ready = true; break; }
  } catch { /* The stack is still starting. */ }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
if (!ready) throw new Error('The screenshot stack did not become ready');

const browser = await chromium.launch();
let client = 0;
try {
  for (const locale of ['fr', 'en']) {
    for (const viewport of [320, 768, 1280]) {
      const context = await browser.newContext({ viewport: { width: viewport, height: 900 } });
      const address = `198.51.100.${++client}`;
      await context.route('**/api/**', route => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': address } }));
      await context.addInitScript(value => localStorage.setItem('pensa-language', value), locale);
      const page = await context.newPage();
      await page.goto('http://localhost:5173/');
      await page.locator('#email').fill('alice@example.test');
      await page.locator('#password').fill('PensaDemo2026!');
      await page.locator('form').filter({ has: page.locator('#email') }).getByRole('button', { name: locale === 'fr' ? 'Se connecter' : 'Sign in' }).click();
      await page.waitForURL(/\/dashboard/);
      await page.goto('http://localhost:5173/household');
      const identity = page.getByRole('button', { name: locale === 'fr' ? 'Voir les envies de Bob Martin' : 'See Bob Martin’s wishes' });
      const row = page.locator('li').filter({ has: identity }).first();
      await row.waitFor();
      for (const width of viewport === 1280 ? [624, 400, 280] : [null]) {
        await row.evaluate((node, value) => { if (value) node.style.width = `${value}px`; }, width);
        const result = await row.evaluate(node => {
          const rowRect = node.getBoundingClientRect();
          const buttons = [...node.querySelectorAll('button')];
          const badge = [...buttons[0].querySelectorAll('span')].find(el => /Admin du foyer|Household admin/.test(el.textContent) && getComputedStyle(el).whiteSpace === 'nowrap');
          const rects = buttons.map(button => button.getBoundingClientRect());
          return {
            rowWidth: rowRect.width,
            overflow: node.scrollWidth > node.clientWidth,
            identityWidth: rects[0].width,
            nameVisible: buttons[0].innerText.includes('Bob Martin'),
            badgeWidth: badge?.getBoundingClientRect().width,
            badgeHeight: badge?.getBoundingClientRect().height,
            enabled: buttons.every(button => !button.disabled),
            count: buttons.length,
            overlaps: rects.some((a, i) => rects.some((b, j) => i < j && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)),
            actionBelow: rects.some((rect, i) => i > 0 && rect.top >= rects[0].bottom - 1),
            pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          };
        });
        assert.equal(result.count, 4);
        assert.equal(result.enabled, true);
        assert.equal(result.nameVisible, true);
        assert.ok(result.identityWidth >= Math.min(256, result.rowWidth) - 1);
        assert.ok(result.badgeWidth > 75 && result.badgeHeight < 25);
        assert.equal(result.overflow, false);
        assert.equal(result.overlaps, false);
        assert.equal(result.pageOverflow, false);
        if (result.rowWidth < 624) assert.equal(result.actionBelow, true);
        console.log(`${locale}: viewport ${viewport}px, row ${result.rowWidth}px passed`);
      }
      await row.getByRole('button', { name: locale === 'fr' ? 'Prévoir un cadeau hors liste pour Bob Martin' : 'Plan an off-list gift for Bob Martin' }).click();
      await page.getByRole('dialog').waitFor();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
