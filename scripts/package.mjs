// Builds the customer download from build/index.html (run `npm run build` first; `npm run package` does everything).
//
// Output:
//   dist/Small-Group-Rotation-Manager/
//     SmallGroupRotationManager.html  START-HERE.pdf  USER-GUIDE.pdf  README.txt
//     PRIVACY-AND-LICENSE.txt  SAMPLE-DATA.json  CHANGELOG.txt
//   dist/Small-Group-Rotation-Manager-v<version>.zip
//
// Needs Chromium via Playwright (for PDFs and user-guide screenshots) and the `zip` command.
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const NAME = 'Small-Group-Rotation-Manager';
const DIST = path.join(root, 'dist');
const OUT = path.join(DIST, NAME);
const ZIP = path.join(DIST, `${NAME}-v${VERSION}.zip`);
const BUILD_HTML = path.join(root, 'build', 'index.html');
const DOCS = path.join(root, 'docs');
const MAX_ZIP_BYTES = 20 * 1024 * 1024;
const today = new Date().toISOString().slice(0, 10);

const log = (...a) => console.log('[package]', ...a);
function fail(msg) {
  console.error('[package] FAILED:', msg);
  process.exit(1);
}

// ---------------------------------------------------------------- 1. Check the build
{
  const m = fs.readFileSync(path.join(root, 'src/lib/backup.ts'), 'utf8').match(/APP_VERSION = '([^']+)'/);
  if (!m || m[1] !== VERSION) fail(`APP_VERSION in src/lib/backup.ts (${m?.[1]}) does not match package.json version (${VERSION})`);
}
if (!fs.existsSync(BUILD_HTML)) fail('build/index.html not found. Run `npm run build` first.');
const html = fs.readFileSync(BUILD_HTML, 'utf8');
{
  // The app must be fully self-contained: no external scripts, styles, fonts or images.
  const external = [...html.matchAll(/<(script|link|img|iframe|source)\b[^>]*\b(?:src|href)\s*=\s*["']?(https?:)?\/\//gi)];
  if (external.length) fail(`build references external resources: ${external.map((m) => m[0].slice(0, 80)).join(', ')}`);
  const cssUrls = [...html.matchAll(/url\(\s*["']?(https?:)?\/\//gi)];
  if (cssUrls.length) fail('build contains CSS url() pointing to a remote host');
  if (!/connect-src 'none'/.test(html)) fail('Content-Security-Policy with connect-src none is missing');
  log(`build/index.html OK (${(html.length / 1024).toFixed(0)} KB, self-contained)`);
}

// ---------------------------------------------------------------- 2. Fresh output folder
fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(ZIP, { force: true });
fs.mkdirSync(OUT, { recursive: true });
const APP = path.join(OUT, 'SmallGroupRotationManager.html');
fs.copyFileSync(BUILD_HTML, APP);

// ---------------------------------------------------------------- 3. SAMPLE-DATA.json (from the app's own sample builder)
{
  const { createServer } = await import('vite');
  const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const sample = await server.ssrLoadModule('/src/lib/sample.ts');
    const backup = await server.ssrLoadModule('/src/lib/backup.ts');
    const text = JSON.stringify(sample.buildSampleBackup(today), null, 2);
    const v = backup.validateBackupText(text);
    if (!v.ok) fail(`SAMPLE-DATA.json does not validate: ${(v.errors ?? []).join('; ')}`);
    fs.writeFileSync(path.join(OUT, 'SAMPLE-DATA.json'), text + '\n');
    const students = JSON.parse(text).data.students.length;
    log(`SAMPLE-DATA.json OK (${students} fictional students, validates as a backup)`);
  } finally {
    await server.close();
  }
}

// ---------------------------------------------------------------- 4. Text documents
const fill = (s) => s.replaceAll('{{VERSION}}', VERSION).replaceAll('{{DATE}}', today);
fs.writeFileSync(path.join(OUT, 'README.txt'), crlf(fill(fs.readFileSync(path.join(DOCS, 'README.txt'), 'utf8'))));
fs.writeFileSync(path.join(OUT, 'CHANGELOG.txt'), crlf(fill(fs.readFileSync(path.join(DOCS, 'CHANGELOG.txt'), 'utf8'))));
fs.writeFileSync(path.join(OUT, 'PRIVACY-AND-LICENSE.txt'), crlf(fill(fs.readFileSync(path.join(DOCS, 'PRIVACY-AND-LICENSE.txt'), 'utf8')).replace('{{THIRD_PARTY}}', thirdPartyNotices())));
log('README.txt, CHANGELOG.txt, PRIVACY-AND-LICENSE.txt written');

// Windows Notepad copes with LF today, but CRLF is the safest choice for customers.
function crlf(s) {
  return s.replace(/\r?\n/g, '\r\n');
}

/** License texts of every production dependency (the packages that can end up in the bundle). */
function thirdPartyNotices() {
  const out = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { cwd: root, encoding: 'utf8' });
  const seen = new Map();
  for (const dir of out.split(/\r?\n/).filter(Boolean)) {
    if (path.resolve(dir) === root) continue;
    const pj = path.join(dir, 'package.json');
    if (!fs.existsSync(pj)) continue;
    const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
    if (p.name.startsWith('@types/')) continue;
    const key = `${p.name}@${p.version}`;
    if (seen.has(key)) continue;
    const licFile = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(f));
    const license = typeof p.license === 'string' ? p.license : p.license?.type ?? 'See package';
    const text = licFile ? fs.readFileSync(path.join(dir, licFile), 'utf8').trim() : `License: ${license} (no license file included in the package).`;
    seen.set(key, { name: p.name, version: p.version, license, url: typeof p.repository === 'string' ? p.repository : p.repository?.url, text });
  }
  const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  const summary = list.map((x) => `  ${x.name} ${x.version} (${x.license})`).join('\n');
  const full = list.map((x) => `${'-'.repeat(70)}\n${x.name} ${x.version}\nLicense: ${x.license}${x.url ? `\nSource: ${x.url.replace(/^git\+/, '')}` : ''}\n\n${x.text}\n`).join('\n');
  log(`third-party notices: ${list.length} packages`);
  return `Components:\n${summary}\n\nThe Inter typeface is used under the SIL Open Font License 1.1 (see @fontsource/inter below).\n\n${full}`;
}

// ---------------------------------------------------------------- 5. Screenshots + PDFs
const { chromium } = require('playwright');
const fontCss = ['400', '500', '600', '700']
  .map((w) => {
    const f = path.join(root, 'node_modules/@fontsource/inter/files', `inter-latin-${w}-normal.woff2`);
    return `@font-face{font-family:'Inter';font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2');}`;
  })
  .join('\n');
const guideCss = fs.readFileSync(path.join(DOCS, 'guide.css'), 'utf8');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sgrm-package-'));
const ctx = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
const consoleErrors = [];
const remoteRequests = [];
try {
  const shots = await takeScreenshots(ctx);
  const docPage = await ctx.newPage();
  for (const [src, dest, title] of [
    ['start-here.html', 'START-HERE.pdf', 'Start Here'],
    ['user-guide.html', 'USER-GUIDE.pdf', 'User Guide'],
  ]) {
    let doc = fill(fs.readFileSync(path.join(DOCS, src), 'utf8')).replace('/*FONTS*/', fontCss).replace('/*GUIDE_CSS*/', guideCss);
    doc = doc.replace(/\{\{SHOT:([a-z]+)\}\}/g, (_, k) => {
      if (!shots[k]) fail(`missing screenshot ${k}`);
      return `<img alt="" src="data:image/jpeg;base64,${shots[k].toString('base64')}" />`;
    });
    if (/\{\{[A-Z_:a-z]+\}\}/.test(doc)) fail(`unfilled placeholder in ${src}`);
    await docPage.setContent(doc, { waitUntil: 'load' });
    await docPage.evaluate(() => document.fonts.ready);
    await docPage.pdf({
      path: path.join(OUT, dest),
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-family:Arial,Helvetica,sans-serif;font-size:7.5pt;color:#7B858D;padding:0 0.8in;display:flex;justify-content:space-between"><span>Small Group Rotation Manager · ${title}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
    log(`${dest} written`);
  }
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
if (consoleErrors.length) fail(`console errors while running the packaged app: ${consoleErrors.join(' | ')}`);
if (remoteRequests.length) fail(`the packaged app made network requests: ${remoteRequests.join(', ')}`);

async function takeScreenshots(context) {
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('request', (r) => {
    if (!/^(file|data|blob|about):/.test(r.url())) remoteRequests.push(r.url());
  });
  const url = 'file://' + APP;
  await page.goto(url);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Explore with sample data/ }).click();
  await page.getByText('Sample data is loaded').first().waitFor();
  const dismissToasts = async () => {
    for (const b of await page.getByRole('button', { name: 'Dismiss' }).all()) await b.click().catch(() => undefined);
  };
  const shot = async (route, prepare) => {
    await page.goto(`${url}#/${route}`);
    await page.waitForTimeout(700);
    if (prepare) await prepare();
    await dismissToasts();
    await page.waitForTimeout(500);
    return page.screenshot({ type: 'jpeg', quality: 82 });
  };
  const shots = {};
  shots.dashboard = await shot('dashboard');
  shots.groups = await shot('groups');
  shots.stations = await shot('stations');
  shots.newschedule = await shot('builder/new');
  shots.timeline = await shot('builder/sample-schedule-literacy?step=timeline');
  shots.rules = await shot('builder/sample-schedule-literacy?step=rules');
  shots.grid = await shot('builder/sample-schedule-literacy?step=grid');
  shots.planner = await shot('planner?week=default');
  shots.live = await shot('live', async () => {
    await page.getByRole('button', { name: 'Set up session' }).click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
  });
  shots.display = await shot('display');
  shots.record = await shot('live', async () => {
    await page.getByRole('button', { name: 'End session' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
    await page.waitForURL(/history\/record/);
  });
  shots.history = await shot('history?tab=missed');
  shots.reports = await shot('reports?report=daily');
  shots.backup = await shot('settings?tab=data');
  // An impossible setup, to show the explanation: Blue Group may not use the only teacher-led station.
  shots.infeasible = await shot('builder/sample-schedule-math?step=rules', async () => {
    await page.getByLabel('Rule', { exact: true }).selectOption('avoid-station');
    await page.getByLabel('Group', { exact: true }).selectOption({ label: 'Blue Group' });
    await page.getByLabel('Station', { exact: true }).selectOption({ label: 'Teacher Table' });
    await page.getByRole('button', { name: 'Add rule' }).click();
    await page.getByRole('tab', { name: /Schedule/ }).click();
    await page.getByRole('button', { name: /Regenerate|Generate schedule/ }).click();
    await page.getByText('No schedule can meet every required rule').waitFor();
    await page.getByText('No schedule can meet every required rule').scrollIntoViewIfNeeded();
  });
  await page.close();
  log(`screenshots taken (${Object.keys(shots).length})`);
  return shots;
}

// ---------------------------------------------------------------- 6. Check folder contents, then zip
const EXPECTED = ['SmallGroupRotationManager.html', 'START-HERE.pdf', 'USER-GUIDE.pdf', 'README.txt', 'PRIVACY-AND-LICENSE.txt', 'SAMPLE-DATA.json', 'CHANGELOG.txt'];
const present = fs.readdirSync(OUT).sort();
const missing = EXPECTED.filter((f) => !present.includes(f));
const extra = present.filter((f) => !EXPECTED.includes(f));
if (missing.length || extra.length) fail(`unexpected folder contents. Missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}`);
for (const f of EXPECTED) if (fs.statSync(path.join(OUT, f)).size === 0) fail(`${f} is empty`);

execFileSync('zip', ['-r', '-X', '-q', '-9', path.basename(ZIP), NAME], { cwd: DIST });
const zipSize = fs.statSync(ZIP).size;
if (zipSize > MAX_ZIP_BYTES) fail(`ZIP is ${(zipSize / 1048576).toFixed(1)} MB, over the 20 MB limit`);

console.log('\nContents of dist/' + NAME + '/');
for (const f of EXPECTED) {
  const p = path.join(OUT, f);
  const size = fs.statSync(p).size;
  const sha = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
  console.log(`  ${f.padEnd(34)} ${(size / 1024).toFixed(0).padStart(6)} KB  sha256:${sha}…`);
}
console.log(`\nZIP: dist/${path.basename(ZIP)}  ${(zipSize / 1048576).toFixed(2)} MB (limit 20 MB)`);
