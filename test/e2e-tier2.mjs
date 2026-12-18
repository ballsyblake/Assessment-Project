// End-to-end checks for Tier 2 clubs and the 2027 additions (exemptions, tier deadlines, evidence notes, value index).
// Usage: start the server on a fresh database (npm run reset && npm start), then
//   BASE=http://localhost:3000 node test/e2e-tier2.mjs [screenshotDir]
// Add SITE_PASSWORD=... if the server runs with a site password.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:3000';
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const errors = [];
let step = 0;

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
  page.on('dialog', (d) => d.accept());
  if (process.env.SITE_PASSWORD) {
    // Pass the site-wide password gate used on public demos.
    await page.goto(`${BASE}/`);
    await page.fill('input[name=password]', process.env.SITE_PASSWORD);
    await Promise.all([page.waitForNavigation(), page.click('button')]);
  }
  return page;
}
async function shot(page, name) {
  if (shots) await page.screenshot({ path: path.join(shots, `${String(++step).padStart(2, '0')}-${name}.png`), fullPage: true });
}
function expect(cond, msg) {
  if (!cond) { errors.push(`FAIL: ${msg}`); console.log(`  FAIL ${msg}`); } else console.log(`  ok   ${msg}`);
}
async function go(page, target) {
  const loc = typeof target === 'string' ? page.locator(target) : target;
  await Promise.all([page.waitForNavigation(), loc.click()]);
}
const flash = async (page) => (await page.locator('.flash').allInnerTexts()).join(' | ');
const text = async (page) => page.locator('main').innerText();

async function login(email) {
  const page = await newPage();
  await page.goto(`${BASE}/dev`);
  await go(page, page.locator('tr', { hasText: email }).locator('button'));
  const link = (await page.content()).match(new RegExp(`to ${email.replace(/\./g, '\\.')}[\\s\\S]*?(http[^"<\\s]+/auth/link/[\\w-]+)`))[1];
  await page.goto(link);
  await page.fill('input[name=email]', email);
  await go(page, 'main button');
  const dev = await page.context().newPage();
  await dev.goto(`${BASE}/dev`);
  const code = (await dev.content()).match(/Your sign-in code: (\d{6})/)[1];
  await dev.close();
  await page.fill('input[name=code]', code);
  await go(page, 'main button');
  return page;
}
const emailOf = (name) => `${name.toLowerCase().replace(' ', '.')}@fq-assess.example`;

console.log('Tier 2 club sees its own rubric');
const club = await login('td@lakeside-juniors.example');
{
  await club.goto(`${BASE}/club`);
  const t = await text(club);
  expect(/Tier 2/i.test(t), 'dashboard names the Tier 2 framework');
  await club.goto(`${BASE}/club/s/planning`);
  const codes = await club.locator('.card.item .code').allInnerTexts();
  expect(codes.length === 8 && codes.includes('P1') && !codes.some((c) => c.startsWith('T2.')), `planning shows the 8 Tier 2 items by their rubric codes (${codes.join(' ')})`);
  expect(!codes.includes('P3'), 'Tier 1-only items are not shown');
}

console.log('Admin: tier deadlines, exemptions, assignments, club profile');
const admin = await login('admin@fq-assess.example');
let clubId;
{
  await admin.goto(`${BASE}/admin`);
  const href = await admin.locator('tr', { hasText: 'Lakeside Juniors' }).locator('a', { hasText: 'Evidence' }).getAttribute('href');
  clubId = Number(href.match(/\d+/)[0]);
  expect(/Tier 2/.test(await admin.locator('tr', { hasText: 'Lakeside Juniors' }).innerText()), 'overview shows the club tier');

  await admin.goto(`${BASE}/admin/phases`);
  const ph = await admin.locator('form[action="/admin/phase-deadlines"] select[name=phase] option').first().getAttribute('value');
  await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=phase]', ph);
  await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=tier]', '2');
  await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=region]', 'Regional');
  const future = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  await admin.fill('form[action="/admin/phase-deadlines"] input[name=deadline]', future);
  await go(admin, 'form[action="/admin/phase-deadlines"] button');
  expect(/Deadline saved/.test(await flash(admin)), `regional Tier 2 ${ph} deadline saved`);
  expect((await admin.locator('tr', { hasText: 'Regional' }).count()) >= 1, 'override listed');
  // Open staff and delivery for all Tier 2 clubs so the club-side checks below can run.
  for (const phase of ['staff', 'delivery']) {
    await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=phase]', phase);
    await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=tier]', '2');
    await admin.selectOption('form[action="/admin/phase-deadlines"] select[name=region]', '*');
    await admin.fill('form[action="/admin/phase-deadlines"] input[name=deadline]', future);
    await go(admin, 'form[action="/admin/phase-deadlines"] button');
  }

  await admin.goto(`${BASE}/admin/club/${clubId}?phase=planning`);
  const card = admin.locator('[id="T2.P2"]');
  await card.locator('summary').click();
  await card.locator('form[action$="/exempt/T2.P2"] input[name=reason]').fill('Club has no senior pathway');
  await go(admin, card.locator('button', { hasText: 'Exempt this item' }));
  expect(/exempted/.test(await flash(admin)), 'admin exempted an item');
  expect(/Remove exemption/.test(await text(admin)), 'exempt item listed with undo');

  await admin.fill('form[action$="/profile"] input[name=fee]', '1450');
  await go(admin, 'form[action$="/profile"] button');
  expect(/saved/.test(await flash(admin)), 'registration fee saved');

  await admin.goto(`${BASE}/admin/assignments?phase=planning&tier=2`);
  const heads = await admin.locator('table.grid-assign th').allInnerTexts();
  expect(heads.includes('P1') && !heads.includes('P3'), 'Tier 2 assignment grid uses Tier 2 items');
  expect(/Lakeside Juniors/.test(await admin.locator('table.grid-assign').innerText()) && !/Riverside/.test(await admin.locator('table.grid-assign').innerText()), 'Tier 2 grid lists only Tier 2 clubs');

  await admin.goto(`${BASE}/admin/club/${clubId}?phase=staff`);
  expect(/T14/.test(await text(admin)) && /T15/.test(await text(admin)), 'staff calculation shows Tier 2 items T14 and T15');

  await admin.goto(`${BASE}/admin/results/${clubId}`);
  expect(/Program Value Index/.test(await text(admin)), 'results show the Club Program Value Index');
  await shot(admin, 'tier2-result');
}

console.log('Club: staff roles, exemption, evidence note');
{
  await club.goto(`${BASE}/club/staff`);
  {
    const roles = await club.locator('select[name=position] option').allInnerTexts();
    expect(roles.includes('Head of Junior Academy') && !roles.includes('Head of Youth Academy'), 'staff roles follow the Tier 2 rubric');
    expect(!(await club.locator('input[name=ss_qualification]').count()), 'no sports science field for Tier 2');
  }
  await shot(club, 'tier2-staff');
  await club.goto(`${BASE}/club/s/planning`);
  expect(/Exempt/.test(await club.locator('[id="T2.P2"]').innerText()), 'club sees the item as exempt');
  await club.goto(`${BASE}/club/s/delivery`);
  const note = club.locator('form[action$="/note"]').first();
  expect(await note.count() > 0, 'Tier 2 delivery open on its own deadline: note field shown');
  await note.locator('input[name=club_note]').fill('Video: https://video.example/abc password on request');
  await go(club, note.locator('button'));
  expect(/Note saved/.test(await flash(club)), 'club saved an external evidence note');
}

await browser.close();
if (errors.length) { console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`); process.exit(1); }
console.log('\nAll Tier 2 checks passed.');
