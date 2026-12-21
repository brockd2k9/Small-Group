// End-to-end test of the PACKAGED single-file application, opened over file:// in Chromium.
// Usage: node e2e/run-e2e.mjs [path/to/SmallGroupRotationManager.html]
// Default file: build/index.html (run `npx vite build` first).
// Writes a JSON summary to e2e/artifacts/e2e-results.json and exits non-zero on any failure.
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const SOURCE = path.resolve(process.argv[2] || 'build/index.html');
if (!fs.existsSync(SOURCE)) {
  console.error(`File not found: ${SOURCE}`);
  process.exit(2);
}
const ART = path.resolve('e2e/artifacts');
fs.mkdirSync(ART, { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.SGRM_TMP || os.tmpdir(), 'sgrm-e2e-'));
// Test a private copy so a rebuild during the run cannot change the file under test.
// (All file:// pages share one storage origin, so the copy behaves exactly like the original.)
const FILE = path.join(WORK, 'app', path.basename(SOURCE));
fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.copyFileSync(SOURCE, FILE);
const PROFILE = path.join(WORK, 'profile');
const DL = path.join(WORK, 'downloads');
fs.mkdirSync(DL, { recursive: true });

const STUDENT = 'Avery Testwell';
const SCHEDULE = 'E2E Morning Rotations';
const GROUP_A = 'Owls';
const GROUP_B = 'Orange Group'; // created by the CSV import
const ST_TEACHER = 'Guided Reading';
const ST_OTHER = 'Listening Center';
const ST_THIRD = 'Word Building';

const results = [];
const consoleErrors = [];
const externalRequests = [];
const started = Date.now();
let ctx;
let page;
let scheduleId = '';
let backupPath = '';

const url = (route = '') => 'file://' + FILE + (route ? '#/' + route : '');
const fileUrl = (file, route = '') => 'file://' + file + (route ? '#/' + route : '');

function watch(p) {
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`${m.text()} @ ${p.url()}`);
  });
  p.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
}

async function launch() {
  ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: true,
    acceptDownloads: true,
    viewport: { width: 1366, height: 900 },
  });
  ctx.on('request', (r) => {
    const u = r.url();
    if (!/^(file|data|blob|about):/i.test(u)) externalRequests.push(u);
  });
  page = ctx.pages()[0] ?? (await ctx.newPage());
  watch(page);
}

async function go(route) {
  await page.goto(url(route));
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(300);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function expectText(text, opts = {}) {
  const loc = (opts.within ?? page).getByText(text, { exact: opts.exact ?? false }).first();
  await loc.waitFor({ state: 'visible', timeout: opts.timeout ?? 6000 });
}

const dialog = () => page.getByRole('dialog').last();

async function check(name, fn) {
  const t0 = Date.now();
  const errBefore = consoleErrors.length;
  try {
    const detail = await fn();
    const newErrors = consoleErrors.slice(errBefore);
    if (newErrors.length) throw new Error(`console errors: ${newErrors.join(' | ')}`);
    results.push({ name, status: 'PASS', ms: Date.now() - t0, detail: detail ?? '' });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    const shot = path.join(ART, `e2e-fail-${results.length + 1}.png`);
    try {
      await page.screenshot({ path: shot, fullPage: true });
    } catch {
      /* page may be closed */
    }
    results.push({ name, status: 'FAIL', ms: Date.now() - t0, error: String(e?.message ?? e).split('\n')[0], screenshot: shot });
    console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split('\n').slice(0, 3).join('\n      ')}`);
  }
}

async function addStudent(first, last, grade) {
  await go('students?new=1');
  const d = dialog();
  await d.getByLabel('First name').fill(first);
  await d.getByLabel('Last name').fill(last);
  await d.locator('#sf-grade').selectOption(grade);
  await d.getByRole('button', { name: 'Add student', exact: true }).click();
  await d.waitFor({ state: 'hidden' });
}

async function addStation(name, capacity, teacherLed) {
  await go('stations');
  await page.getByRole('button', { name: 'Create station' }).first().click();
  const d = dialog();
  await d.getByLabel('Station name').fill(name);
  await d.getByLabel(/^Capacity/).fill(String(capacity));
  if (teacherLed) await d.getByRole('checkbox', { name: /Needs teacher supervision/ }).check();
  await d.getByRole('button', { name: 'Create station', exact: true }).click();
  await d.waitFor({ state: 'hidden' });
}

const studentRowCount = () => page.locator('table tbody tr').count();

async function download(trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), trigger()]);
  const target = path.join(DL, dl.suggestedFilename());
  await dl.saveAs(target);
  return target;
}

const timerText = () => page.locator('p.font-mono').first().textContent();
const toSeconds = (t) => {
  const m = String(t).trim().match(/(\d+):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

async function pdfText(file) {
  const pdftotext = ['/usr/bin/pdftotext', '/usr/local/bin/pdftotext'].find((p) => fs.existsSync(p));
  return pdftotext ? execFileSync(pdftotext, ['-layout', file, '-']).toString() : null;
}

// ---------------------------------------------------------------------------
await launch();

await check('01 First run: onboarding, empty workspace, getting-started checklist', async () => {
  await page.goto(url());
  await page.getByRole('list', { name: 'Introduction steps' }).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Your name').fill('Ms. Example');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Start with my own class/ }).click();
  await page.getByRole('list', { name: 'Introduction steps' }).waitFor({ state: 'hidden' });
  await go('dashboard');
  await expectText('Getting started');
  await go('students');
  await expectText('No students yet');
  await go('stations');
  await expectText('No stations yet');
  await go('builder');
  await expectText('No schedules yet');
  await go('history');
  await expectText('No sessions recorded yet');
  await go('settings?tab=staff');
  await expectText('Ms. Example');
  return 'onboarding completed with a teacher name; empty states shown';
});

await check('02 Keyboard: Tab reaches sidebar links with a visible focus indicator', async () => {
  await go('dashboard');
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  let info = null;
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        tag: el.tagName,
        text: (el.textContent || '').trim().slice(0, 40),
        inNav: !!el.closest('nav'),
        outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0,
        shadow: cs.boxShadow && cs.boxShadow !== 'none',
      };
    });
    if (info && info.tag === 'A' && info.inNav) break;
  }
  assert(info && info.tag === 'A' && info.inNav, `focus did not reach a sidebar link (last: ${JSON.stringify(info)})`);
  assert(info.outline || info.shadow, `no visible focus indicator on "${info.text}"`);
  return `focused "${info.text}"`;
});

await check('03 Students: add, CSV import with a Group column, search', async () => {
  await addStudent('Avery', 'Testwell', '2');
  await addStudent('Jordan', 'Placeholder', '2');
  await go('students');
  await expectText(STUDENT);
  const csv = path.join(WORK, 'class-list.csv');
  fs.writeFileSync(
    csv,
    '\uFEFFFirst Name,Last Name,Grade,Student ID,Group,Notes\r\nCasey,Imported,2,,Orange Group,\r\nRiley,Imported,2,,Orange Group,\r\nMorgan,Imported,2,,Orange Group,\r\nQuinn,Imported,2,,Orange Group,\r\n,NoFirstName,2,,,\r\n',
  );
  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  await dialog().getByTestId('csv-input').setInputFiles(csv);
  await dialog().getByText('1 row will be skipped').waitFor();
  await dialog().getByRole('button', { name: 'Import 4 students' }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
  const n = await studentRowCount();
  assert(n === 6, `expected 6 students after import, got ${n}`);
  await page.getByLabel('Search students').fill('Testwell');
  await page.waitForTimeout(300);
  assert((await studentRowCount()) === 1, 'search did not narrow to one student');
  await go('groups');
  await expectText(GROUP_B);
  return '2 added + 4 imported (1 bad row skipped); import created "Orange Group"';
});

await check('04 Groups and stations: create group with members, three stations (one teacher-led)', async () => {
  await go('groups');
  await page.getByRole('button', { name: /Create group/ }).first().click();
  const d = dialog();
  await d.getByLabel('Group name').fill(GROUP_A);
  await d.getByRole('checkbox', { name: /Avery Testwell/ }).check();
  await d.getByRole('checkbox', { name: /Jordan Placeholder/ }).check();
  await d.getByRole('button', { name: 'Create group', exact: true }).click();
  await d.waitFor({ state: 'hidden' });
  await go('groups');
  await expectText(GROUP_A);
  await addStation(ST_TEACHER, 6, true);
  await addStation(ST_OTHER, 6, false);
  await addStation(ST_THIRD, 6, false);
  await go('stations');
  for (const s of [ST_TEACHER, ST_OTHER, ST_THIRD]) await expectText(s);
  return 'group of 2, Orange Group of 4, 3 stations';
});

await check('05 Schedule: create from blank, generate a valid schedule', async () => {
  await go('builder/new?template=blank');
  await page.getByLabel('Schedule name').fill(SCHEDULE);
  for (const g of [GROUP_A, GROUP_B]) {
    const cb = page.getByRole('checkbox', { name: new RegExp(g) });
    if (await cb.count()) await cb.first().check();
  }
  await page.getByRole('button', { name: 'Create schedule' }).click();
  await page.waitForURL(/#\/builder\/(?!new)[^/?]+/);
  scheduleId = page.url().split('#/builder/')[1].split('?')[0];
  assert(scheduleId, 'no schedule id');
  await go(`builder/${scheduleId}?step=grid`);
  await page.getByRole('button', { name: /Generate schedule|Regenerate/ }).click();
  await page.getByText('Valid schedule', { exact: true }).first().waitFor({ timeout: 15000 });
  const cells = await page.locator('[data-cell]').count();
  const empty = await page.locator('[data-cell]').filter({ hasText: 'Empty' }).count();
  assert(cells > 0 && empty === 0, `${empty} of ${cells} cells empty after generating`);
  const led = await page.getByText('Led by Ms. Example').count();
  assert(led > 0, 'teacher-led station is not shown as led by the teacher');
  return `${cells} cells filled, teacher-led cells staffed`;
});

await check('06 Grid editor: keyboard edit, lock, undo and redo', async () => {
  await go(`builder/${scheduleId}?step=grid`);
  const first = page.locator('[data-cell]').first();
  const key = await first.getAttribute('data-cell');
  const cell = () => page.locator(`[data-cell="${key}"]`);
  await first.focus();
  await page.keyboard.press('Enter');
  await dialog().waitFor();
  await dialog().getByRole('checkbox', { name: /Lock this cell/ }).check();
  await dialog().getByRole('button', { name: 'Save', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  assert(/locked/.test(await cell().getAttribute('aria-label')), 'cell not locked after save');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  assert(!/locked/.test(await cell().getAttribute('aria-label')), 'undo did not remove the lock');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(250);
  assert(/locked/.test(await cell().getAttribute('aria-label')), 'redo did not restore the lock');
  // Regenerate keeps the locked cell
  const before = await cell().getAttribute('aria-label');
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await page.getByText('Valid schedule', { exact: true }).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(300);
  assert((await cell().getAttribute('aria-label')) === before, 'locked cell changed on regenerate');
  return `cell ${key} locked, undone, redone, kept on regenerate`;
});

await check('07 Infeasible rules are explained, never shown as valid', async () => {
  await go(`builder/${scheduleId}?step=rules`);
  for (const st of [ST_TEACHER, ST_OTHER, ST_THIRD]) {
    await page.getByLabel('Rule', { exact: true }).selectOption('avoid-station');
    await page.getByLabel('Group', { exact: true }).selectOption({ label: GROUP_A });
    await page.getByLabel('Station', { exact: true }).selectOption({ label: st });
    await page.getByRole('button', { name: 'Add rule' }).click();
    await page.waitForTimeout(200);
  }
  await go(`builder/${scheduleId}?step=grid`);
  assert((await page.getByText('Valid schedule', { exact: true }).count()) === 0, 'schedule still reported as valid while it breaks required rules');
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await page.getByText('No schedule can meet every required rule').first().waitFor({ timeout: 20000 });
  const text = await page.locator('[role=alert]').first().innerText();
  assert(/Owls/.test(text), `explanation does not name the group: ${text.slice(0, 200)}`);
  // Remove the rules again
  await go(`builder/${scheduleId}?step=rules`);
  while ((await page.getByRole('button', { name: 'Delete rule' }).count()) > 0) {
    await page.getByRole('button', { name: 'Delete rule' }).first().click();
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(500);
  await go(`builder/${scheduleId}?step=grid`);
  await page.getByRole('button', { name: /Generate schedule|Regenerate/ }).click();
  await page.getByText('Valid schedule', { exact: true }).first().waitFor({ timeout: 15000 });
  return text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' / ').slice(0, 160);
});

await check('08 Weekly planner: assign a day and copy it to another day', async () => {
  await go('planner?week=default');
  await page.getByLabel('Schedule for Monday').selectOption({ label: SCHEDULE });
  await page.waitForTimeout(300);
  await page.getByLabel('Copy Monday to another day').selectOption('tue');
  await page.waitForTimeout(400);
  const tue = page.getByLabel('Schedule for Tuesday');
  assert((await tue.inputValue()) === scheduleId, `Tuesday not set to the schedule (value ${await tue.inputValue()})`);
  await go('planner?week=default');
  assert((await page.getByLabel('Schedule for Tuesday').inputValue()) === scheduleId, 'copy not saved');
  return 'Monday → Tuesday';
});

await check('09 Live rotations: timer survives reload, pause holds, end and record participation', async () => {
  await go(`live?schedule=${scheduleId}`);
  await page.getByRole('button', { name: 'Set up session' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForTimeout(2200);
  const t1 = toSeconds(await timerText());
  await page.reload();
  await page.waitForTimeout(1500);
  const t2 = toSeconds(await timerText());
  assert(t2 < t1 && t1 - t2 <= 4, `timer did not continue across reload (${t1} → ${t2})`);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(300);
  const p1 = await timerText();
  await page.waitForTimeout(1500);
  assert((await timerText()) === p1, 'timer moved while paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('button', { name: 'Classroom display' }).click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'End session' }).click();
  await dialog().getByRole('button', { name: 'End session' }).click();
  await page.waitForURL(/history\/record/);
  await page.waitForTimeout(400);
  await page.locator('[role=radiogroup]').first().getByRole('radio', { name: 'Absent' }).click();
  await page.getByRole('button', { name: 'Mark everyone not yet set as completed' }).click();
  await dialog().getByRole('button', { name: 'Mark completed' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText(/already recorded/).first().waitFor({ timeout: 6000 });
  await go('history');
  await expectText('4 of 4 records');
  await expectText('1 absent');
  return `timer ${t1}s → ${t2}s across reload; participation saved`;
});

await check('10 Reports: daily schedule PDF has US Letter pages numbered "Page X of Y"', async () => {
  await go('reports?report=daily');
  const report = page.getByTestId('report');
  await report.waitFor();
  const sel = page.getByLabel('Schedule', { exact: true });
  if ((await sel.inputValue()) !== scheduleId) await sel.selectOption(scheduleId);
  await report.getByText(SCHEDULE).first().waitFor();
  await page.emulateMedia({ media: 'print' });
  const pdf = path.join(ART, 'e2e-daily-report.pdf');
  await page.pdf({ path: pdf, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  const size = fs.statSync(pdf).size;
  assert(size > 5000, `PDF too small (${size} bytes)`);
  const text = await pdfText(pdf);
  if (text === null) return `PDF ${size} bytes (pdftotext unavailable; page-number check skipped)`;
  assert(/Page 1 of \d+/.test(text), 'PDF has no "Page 1 of N" footer');
  assert(text.includes(SCHEDULE), 'PDF does not contain the schedule name');
  const info = execFileSync(['/usr/bin/pdfinfo', '/usr/local/bin/pdfinfo'].find((p) => fs.existsSync(p)) || 'pdfinfo', [pdf]).toString();
  assert(/612 x 792/.test(info), `PDF is not US Letter: ${info.match(/Page size:.*/)?.[0]}`);
  return `PDF ${text.match(/Page 1 of (\d+)/)[1]} page(s), Letter, page numbers present`;
});

await check('11 Downloads: JSON backup and three CSV exports', async () => {
  await go('settings?tab=data');
  backupPath = await download(() => page.getByRole('button', { name: 'Download backup file' }).click());
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert(backup.app === 'small-group-rotation-manager', `wrong app id ${backup.app}`);
  assert(backup.formatVersion === 1, 'wrong format version');
  assert(backup.data.students.length === 6, `backup has ${backup.data.students.length} students`);
  assert(backup.data.schedules.some((s) => s.id === scheduleId), 'backup missing schedule');
  assert(backup.data.sessions.length > 0, 'backup has no session records');
  const card = page.locator('.card').filter({ hasText: 'Export spreadsheets (CSV)' });
  const out = [];
  for (const n of ['Students', /^Schedules/, /^Session history/]) {
    const f = await download(() => card.getByRole('button', { name: n }).click());
    const txt = fs.readFileSync(f, 'utf8');
    assert(txt.split(/\r?\n/).filter(Boolean).length >= 2, `${path.basename(f)} has no data rows`);
    out.push(path.basename(f));
  }
  return `${path.basename(backupPath)}; ${out.join(', ')}`;
});

await check('12 Restore: malformed file rejected, replace with REPLACE, clear all, merge restore', async () => {
  await go('settings?tab=data');
  const bad = path.join(WORK, 'broken-backup.json');
  fs.writeFileSync(bad, '{"app":"small-group-rotation-manager","formatVersion":1,"data":{"students":[{"id":');
  await page.locator('#restore-file').setInputFiles(bad);
  await dialog().getByText('This file cannot be restored').waitFor();
  await dialog().getByText('No changes were made to your records.').waitFor();
  await dialog().getByRole('button', { name: 'Close', exact: true }).click();
  const wrong = path.join(WORK, 'other.json');
  fs.writeFileSync(wrong, JSON.stringify({ app: 'reading-intervention-manager', formatVersion: 1, data: {} }));
  await page.locator('#restore-file').setInputFiles(wrong);
  await dialog().getByText('This file cannot be restored').waitFor();
  await dialog().getByRole('button', { name: 'Close', exact: true }).click();
  await go('students');
  assert((await studentRowCount()) === 6, 'student count changed after rejected restore');

  await addStudent('Temporary', 'Extra', '1');
  await go('settings?tab=data');
  await page.locator('#restore-file').setInputFiles(backupPath);
  await dialog().getByText('Review backup before restoring').waitFor();
  await dialog().getByRole('radio', { name: 'Replace all records' }).click();
  await dialog().getByRole('button', { name: 'Replace and restore' }).click();
  const confirmDlg = page.getByRole('dialog', { name: 'Replace all current records?' });
  await confirmDlg.waitFor();
  const confirmBtn = confirmDlg.getByRole('button', { name: 'Replace my records' });
  assert(await confirmBtn.isDisabled(), 'confirm enabled before typing REPLACE');
  await confirmDlg.locator('#confirm-typed').fill('REPLACE');
  await confirmBtn.click();
  await page.getByRole('dialog').first().waitFor({ state: 'hidden', timeout: 10000 });
  await go('students');
  await expectText(STUDENT);
  assert((await page.getByText('Temporary Extra').count()) === 0, 'extra student survived replace');

  await go('settings?tab=data');
  await page.getByRole('button', { name: 'Clear all data' }).click();
  const clr = dialog();
  await clr.locator('#confirm-typed').fill('DELETE ALL');
  await clr.getByRole('button', { name: 'Delete everything' }).click();
  await clr.waitFor({ state: 'hidden' });
  await go('students');
  await expectText('No students yet');
  await go('settings?tab=data');
  await page.locator('#restore-file').setInputFiles(backupPath);
  await dialog().getByText('Review backup before restoring').waitFor();
  await dialog().getByRole('radio', { name: 'Add missing records' }).click();
  await dialog().getByRole('button', { name: 'Add missing records' }).click();
  await page.getByRole('dialog').first().waitFor({ state: 'hidden', timeout: 10000 });
  await go('students');
  await expectText(STUDENT);
  assert((await studentRowCount()) === 6, 'merge restore did not bring back 6 students');
  await go(`builder/${scheduleId}?step=grid`);
  await page.getByText('Valid schedule', { exact: true }).first().waitFor();
  return 'malformed + foreign files rejected; replace and merge restore verified';
});

await check('13 Persistence: browser restart and a moved, renamed copy of the HTML file', async () => {
  await page.waitForTimeout(3000); // let the recovery snapshot settle as a real user would
  await ctx.close();
  await launch();
  await go('students');
  await expectText(STUDENT, { timeout: 8000 });
  assert((await studentRowCount()) === 6, 'students missing after restart');
  await go('builder');
  await expectText(SCHEDULE);
  const otherDir = path.join(WORK, 'Moved Folder');
  fs.mkdirSync(otherDir, { recursive: true });
  const copy = path.join(otherDir, 'Renamed Copy.html');
  fs.copyFileSync(FILE, copy);
  await page.goto(fileUrl(copy, 'students'));
  await page.waitForTimeout(500);
  await expectText(STUDENT, { timeout: 8000 });
  return 'data present after restart and from a renamed copy in another folder';
});

await check('14 Recovery: database lost, recovery copy offered and restored', async () => {
  await go('dashboard');
  await page.waitForTimeout(2500); // snapshot is written a moment after changes
  const hasSnap = await page.evaluate(() => !!localStorage.getItem('sgrm.recoverySnapshot.v1'));
  assert(hasSnap, 'no recovery snapshot in localStorage');
  await page.close();
  const p = await ctx.newPage();
  watch(p);
  await p.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-deleted')) {
      sessionStorage.setItem('e2e-deleted', '1');
      indexedDB.deleteDatabase('SmallGroupRotationManager');
    }
  });
  page = p;
  await page.goto(url('students'));
  await page.getByText('Recovery copy found').waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Restore recovery copy' }).click();
  await page.waitForTimeout(1500);
  await go('students');
  await expectText(STUDENT, { timeout: 8000 });
  assert((await studentRowCount()) === 6, 'recovery did not bring back 6 students');
  return 'IndexedDB deleted; recovery prompt restored 6 students';
});

await check('15 Sample data: load 20 fictional students, remove them, own data kept', async () => {
  await go('settings?tab=data');
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expectText('Loaded: 20 sample students', { timeout: 8000 });
  await go('students');
  await page.waitForTimeout(300);
  const total = await studentRowCount();
  assert(total === 26, `expected 26 students with sample data, got ${total}`);
  await go('settings?tab=data');
  await page.getByRole('button', { name: 'Remove sample data' }).click();
  await dialog().getByRole('button', { name: 'Remove sample data' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await go('students');
  await page.waitForTimeout(300);
  const after = await studentRowCount();
  assert(after === 6, `expected 6 students after removing samples, got ${after}`);
  await go('builder');
  await expectText(SCHEDULE);
  return '6 → 26 → 6 students';
});

await check('16 Keyboard: Escape closes a modal', async () => {
  await go('students');
  await page.getByRole('button', { name: 'Add student', exact: true }).first().click();
  await dialog().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  return 'Add student dialog closed with Escape';
});

await check('17 Offline: no network requests, no remote assets in the HTML', async () => {
  const html = fs.readFileSync(FILE, 'utf8');
  const remoteTag = html.match(/<(script|link|img|iframe|source|video|audio)\b[^>]*\b(src|href)\s*=\s*["']?(https?:)?\/\//i);
  assert(!remoteTag, `remote asset reference: ${remoteTag?.[0].slice(0, 120)}`);
  const remoteCss = html.match(/url\(\s*["']?(https?:)?\/\/[^)]+\)/i);
  assert(!remoteCss, `remote CSS url(): ${remoteCss?.[0]}`);
  assert(!/@import\s+(url\()?["']?https?:/i.test(html), 'remote @import');
  assert(/connect-src 'none'/.test(html), 'Content-Security-Policy with connect-src none is missing');
  assert(externalRequests.length === 0, `external requests: ${[...new Set(externalRequests)].slice(0, 5).join(', ')}`);
  return `HTML ${(html.length / 1024).toFixed(0)} KB, 0 external requests`;
});

await check('18 No console errors or page errors during the run', async () => {
  assert(consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
  return '0 errors';
});

await ctx.close();
const failed = results.filter((r) => r.status === 'FAIL');
const summary = {
  file: SOURCE,
  bytes: fs.statSync(FILE).size,
  ranAt: new Date().toISOString(),
  durationSeconds: Math.round((Date.now() - started) / 100) / 10,
  passed: results.length - failed.length,
  failed: failed.length,
  checks: results,
  consoleErrors,
  externalRequests: [...new Set(externalRequests)],
};
fs.writeFileSync(path.join(ART, 'e2e-results.json'), JSON.stringify(summary, null, 2));
fs.rmSync(WORK, { recursive: true, force: true });
console.log(`\n${summary.passed}/${results.length} checks passed in ${summary.durationSeconds}s. Summary: e2e/artifacts/e2e-results.json`);
process.exit(failed.length ? 1 : 0);
