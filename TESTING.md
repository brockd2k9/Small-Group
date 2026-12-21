# Small Group Rotation Manager: testing record

Version 1.0.0. Everything below was run on Linux (container), Chromium as bundled with Playwright, headless. Nothing here was tested on Windows or macOS desktops, in a real Chrome or Edge install, or on any other device. Those gaps are listed under "Not tested".

## 1. Automated unit and integration tests (Vitest)

`npm run test`: **75 tests passed** in 3 files.

| File | Tests | Covers |
| --- | --- | --- |
| `tests/scheduler.test.ts` | 36 | Timeline building, generation, determinism, sharing, uneven durations, station windows and days, staffing, rules, locks, fill mode, performance (8 groups × 8 rotations × 10 stations), the hard scenarios below, all 7 built-in templates. |
| `tests/data.test.ts` | 22 | Dexie repository with fake-indexeddb: validation, archive, delete cascades, multi-group membership, CSV import, schedule and week-plan duplication, backup round-trip, merge and replace restore, undo, rejection of bad files, sample load/remove. |
| `tests/logic.test.ts` | 17 | Live timer (timestamps, pause/resume, auto-advance after the app was closed, next/previous/restart), time helpers, CSV parsing, export and formula-injection guard, participation and station-usage figures, plan resolution for a date. |

Hard scheduling scenarios, each asserting an infeasible or conflicting result and the plain-language explanation and suggestions:

- more groups than available stations;
- a group larger than a station's capacity;
- a manual edit that overfills a station;
- one adult on two teacher-led stations at the same time;
- a fixed-staff station while that adult is unavailable;
- a group required to get teacher-led time but kept away from the only teacher-led station;
- a teacher unavailable for part of the schedule;
- two teacher-led stations required with one adult (proven by search, not precheck);
- rotations running past the end time;
- a rotation overlapping lunch or unavailable time;
- conflicting locked cells (with an "unlock" suggestion);
- a student in two groups at once;
- more required visits than rotations;
- the no-repeat policy with too few stations (with an "allow repeats" suggestion);
- station-day rules;
- a locked cell at an unavailable time.

`npm run typecheck` is clean.

## 2. End-to-end test of the packaged file (Playwright)

`node e2e/run-e2e.mjs dist/Small-Group-Rotation-Manager/SmallGroupRotationManager.html`

Result: **18/18 checks passed** in about 42 seconds, with 0 console errors and 0 network requests. Details are in `e2e/artifacts/e2e-results.json`, which is generated and not committed. The file is opened over `file://` in a persistent browser profile, the way a teacher would open it.

| # | Check |
| --- | --- |
| 01 | First run: onboarding with a teacher name, then "Start with my own class"; empty states on every main page; the teacher is created as an adult. |
| 02 | Keyboard: Tab reaches the sidebar with a visible focus indicator. |
| 03 | Students added by hand, then a CSV import with a Group column: 4 imported, 1 bad row skipped and reported, group created; search. |
| 04 | Group created with members; three stations, one teacher-led. |
| 05 | Blank schedule created and generated: valid, every cell filled, the teacher-led station shown "Led by" the teacher. |
| 06 | Grid: cell opened with the keyboard (Enter), locked, Ctrl+Z / Ctrl+Y, and the locked cell kept on regenerate. |
| 07 | Required rules that make the schedule impossible: the schedule is never shown as valid, the explanation names the group, and removing the rules makes it valid again. |
| 08 | Weekly planner: assign Monday, copy to Tuesday, persisted. |
| 09 | Live: the timer keeps counting across a page reload (1198 s → 1197 s), pause holds, the classroom display opens and Escape closes it; End session leads to Record participation (1 absent, rest completed), the saved rows become read-only, and history shows 4 records. |
| 10 | Daily schedule report printed to PDF: US Letter (612 × 792 pt), "Page 1 of N" footer, schedule name present. |
| 11 | JSON backup (app id and format checked) and three CSV exports, each with data rows. |
| 12 | Restore: malformed and foreign files rejected with no change; replace requires typing REPLACE and removes extra records; Clear all requires DELETE ALL; merge restore brings everything back. |
| 13 | Browser closed and relaunched: data kept. A copy of the HTML, renamed and moved to another folder, shows the same data. |
| 14 | Recovery: IndexedDB deleted, so the app offers its localStorage recovery copy, and restoring brings back all 6 students. |
| 15 | Sample data: load (20 fictional students), then remove; own records untouched. |
| 16 | Escape closes a modal dialog. |
| 17 | Offline: no remote `src`/`href`/`url()`/`@import` in the HTML; CSP `connect-src 'none'`; zero non-file requests during the whole run. |
| 18 | No console or page errors during the run. |

Earlier during development, a route smoke test opened all 28 routes with sample data loaded. Every page rendered with 0 errors and 0 requests.

## 3. Packaging checks (`scripts/package.mjs`)

- The app HTML is self-contained (765 KB; no external references).
- `SAMPLE-DATA.json` validates as a restorable backup (20 fictional students, 4 groups, 5 stations).
- 15 guide screenshots were taken from the built app with sample data.
- START-HERE.pdf (2 pages) and USER-GUIDE.pdf (21 pages) are US Letter with "Page X of Y" footers. Their pages were reviewed visually.
- The ZIP is `Small-Group-Rotation-Manager-v1.0.0.zip`: 2.4 MB (limit 20 MB), 7 files in one folder.

## 4. Manual and visual checks done here

- Screenshots were reviewed for these screens: dashboard, groups, stations, new schedule, timeline, rules, grid (valid and infeasible), weekly planner, live page, classroom display, record participation, session history (missed), reports, and data & backups.
- All seven reports were previewed with sample data. The daily and weekly reports were also printed to PDF.
- Narrow weekly-planner columns: the day preview was fixed to stay compact.

## 5. Not tested (honest limits)

- **Real desktop browsers:** Google Chrome and Microsoft Edge on Windows and macOS were not run. Behavior is expected to match, since this is the same Chromium engine, but it was not verified.
  - Not verified: file-association and "Open with" steps, the download location prompt, the OS print dialog, and real printers.
- **Firefox and Safari:** not supported, and not tested.
- **Chromebooks** (including managed ones that wipe data at sign-out), **iPads/Android tablets** and **phones:** not tested. The layout is responsive, but touch drag-and-drop in the grid was not tested. The cell editor's swap option works without dragging.
- **Fullscreen API** on the classroom display: the button is present; headless Chromium cannot confirm the real fullscreen behavior on a projector.
- **Sound** cues: WebAudio beeps run without errors, but audio output was not heard.
- **Screen readers** (NVDA, JAWS, VoiceOver): not tested. Labels and roles were checked in code and through Playwright's accessibility queries only.
- **Long-term storage behavior:** browser eviction under storage pressure, and school IT policies that clear site data.
- **Large data sets** beyond the scheduler performance test (8 × 8 × 10) and the 20-student sample, for example several years of session history.
