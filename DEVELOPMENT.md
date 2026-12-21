# Small Group Rotation Manager: development notes

An offline, single-file web application for planning and running small-group classroom rotations. It is sold as a digital download, so the finished product is one HTML file plus documentation, packaged in a ZIP.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies (Node 20+). |
| `npm run dev` | Vite dev server with hot reload. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run test` | Vitest unit and integration tests (scheduler, data layer, logic). |
| `npm run build` | Builds the self-contained `build/index.html`. |
| `npm run e2e` | Playwright end-to-end run against `build/index.html` over `file://`. Pass a path to test another file: `node e2e/run-e2e.mjs dist/Small-Group-Rotation-Manager/SmallGroupRotationManager.html`. |
| `npm run package` | Typecheck, test, build, then `scripts/package.mjs`, which writes `dist/Small-Group-Rotation-Manager/` and the ZIP. |

`package.mjs` uses the pre-installed Chromium through Playwright to take the guide screenshots and print `START-HERE.pdf` and `USER-GUIDE.pdf`. The ZIP is written with the system `zip` command.

## Relationship to Reading Intervention Manager

This product reuses the architecture of the existing Reading Intervention Manager (RIM). That repository was read, not changed, and nothing here writes to its directory or release files. This app has its own name, database, storage keys, backup app id, file names and visual mark.

**Reused from RIM, with the same approach:**

- The single-file Vite build (`vite-plugin-singlefile`), with fonts inlined through `@fontsource` and a CSP meta tag (`connect-src 'none'`, no remote sources).
- A hash router, so routes work over `file://`.
- Dexie/IndexedDB storage with a `meta` table for settings and state.
- Change tracking that powers the "Saved on this computer" indicator.
- A recovery snapshot in `localStorage`, offered when the database is found empty.
- The backup format: app id, format version, validation before restore, merge or replace, typed confirmation, and undo of the last restore.
- The modal, toast and confirm patterns, and much of the UI component library.
- Print CSS with US Letter pages and "Page X of Y" footers.
- Some screens were adapted from RIM: the Data management screen, the privacy notice, the Help page structure and the onboarding layout.
- `scripts/package.mjs`, `e2e/run-e2e.mjs`, and `docs/guide.css` were adapted from RIM's packaging and tests.

**New in this product:**

- The data model: students, groups, stations, staff, schedules, week plans, sessions and templates.
- The scheduler.
- The builder, grid editor, weekly planner, live timer and display, participation recording, and all seven reports.

**Identity:**

| Item | Value |
| --- | --- |
| IndexedDB name | `SmallGroupRotationManager` |
| Recovery key | `sgrm.recoverySnapshot.v1` |
| Backup app id | `small-group-rotation-manager` (format version 1) |
| Backup file name | `SGRM-Backup-YYYY-MM-DD-HHMM.json` |

Because every `file://` page shares one storage origin in Chromium, the distinct database name is what keeps the two products' records separate when both are used in the same browser.

## Source layout

```
src/
  main.tsx              entry; mounts <Boot>
  app/
    Boot.tsx            opens the DB, recovery prompt, storage-error screen, snapshot scheduling
    App.tsx             route table
    Shell.tsx           collapsible sidebar, top bar (save status, backup reminder, New menu)
    context.tsx         settings context (formatters) and UI context (toast, confirm)
    data.ts             live queries (dexie-react-hooks)
    router.ts           hash router helpers
  components/           ui.tsx (primitives), domain.tsx (color dots, day pickers...), brand.tsx
  lib/
    types.ts            the data model
    db.ts               Dexie schema, meta helpers, change tracking
    repo.ts             every write: CRUD, archive, cascades, activity log
    scheduler.ts        constraint solver, analysis, explanations (pure; no DB access)
    live.ts             timestamp-based live timer state machine (pure)
    plan.ts             which schedule applies to a date (week plan → recurring week → schedule days)
    backup.ts           export, validate, merge/replace restore, undo restore, recovery snapshot
    sample.ts           fictional sample data (marked isSample; removable)
    templates.ts        7 built-in configurations and user templates
    csv.ts, csvImport.ts, exports.ts   CSV parsing and export
    insights.ts         dashboard and report figures
    time.ts, dates.ts   time and date helpers
  pages/                one folder per sidebar section, plus onboarding and help
tests/                  vitest (fake-indexeddb for data tests)
e2e/run-e2e.mjs         packaged-file end-to-end test
scripts/package.mjs     release packaging
docs/                   guide sources (HTML + CSS) and text files for the release folder
```

## Data model and persistence

- Every record has a UUID `id`, `createdAt` and `updatedAt`. Sample records have `isSample: true`.
- Groups store `studentIds`, so a student can be in several groups.
- A schedule holds its time `blocks` (rotations, transitions, breaks, lunch, unavailable), `groupIds`, `stationIds`, `staffIds`, staff unavailability, `rules`, `repeatPolicy`, `assignments` (groupId × blockId → stationId, activity, locked), and `generated` (the last automatic result, used by "Reset to generated").
- Week plans are keyed by the Monday date or by `default` (the recurring week). Each day maps to a schedule id or `null` (no rotations). A missing key means "follow the recurring week".
- Every write goes through `repo.ts`. Deletes cascade: deleting a student removes their group memberships and session entries; deleting a group or station prunes it from schedules. The UI always confirms before a delete.
- The builder saves automatically: a 350 ms debounce, flushed on step change, unmount and `pagehide`.
- `Boot` writes the recovery snapshot a few seconds after changes and on `pagehide`. When the snapshot is over 4 MB it is skipped, and the backup file remains the real safety net.

## Scheduler design (`src/lib/scheduler.ts`)

The scheduler is pure TypeScript and deterministic: the same input always gives the same output. Nothing in it is random.

1. **Analysis (`analyzeSchedule`).** This is the single source of truth for conflicts. It checks a schedule, generated or hand-edited, for:
   - capacity;
   - sharing without permission;
   - teacher-led stations with no free adult (adults are matched to stations per rotation, so one adult never leads two stations at once);
   - staff unavailability;
   - unavailable stations;
   - required and preferred rules;
   - repeats;
   - timeline problems.

   It returns conflicts with plain-language messages, the cells involved, and the staffing chosen per rotation. A schedule is reported as valid only when this analysis has zero errors. The builder header, grid, planner badge, live page and reports all use it.

2. **Search.** Backtracking over group × rotation cells:
   - Cells are ordered by the minimum-remaining-values heuristic.
   - Candidate stations are ordered by preference score.
   - Locked cells are fixed.
   - Feasibility is checked incrementally: seats, sharing, adult matching, rules, repeats.
   - A node budget bounds the run time. When the budget runs out, the result says so and does not claim the problem is impossible.

3. **Infeasibility explanation.** Before searching, `precheck` finds structural impossibilities and words them in terms of the user's own groups, stations and rules. Examples:
   - more groups than usable seats;
   - a group larger than any station allows;
   - more teacher-led sessions than adults;
   - a group that must get a teacher-led session while a required rule keeps it away from the only teacher-led station.

   If the search still fails, the solver tests relaxations one at a time and suggests only those it has shown to work:
   - make a rule preferred;
   - allow repeats;
   - allow sharing;
   - unlock a cell.

   It also returns the best partial arrangement, which keeps locked cells and leaves cells empty rather than breaking a rule. That partial result is never labelled valid.

4. **Priorities.** Preferred rules, the repeat policy ("avoid"), each group's preferred station and minimal sharing feed the candidate order and a final score. Required rules are hard constraints.

`tests/scheduler.test.ts` covers the hard scenarios:
- more groups than stations;
- one adult with two teacher-led stations;
- staff unavailability;
- capacity overflow;
- locked cells;
- conflicting required rules;
- repeat policies;
- determinism;
- partial fill;
- the plain-language explanations.

## Live timer

`lib/live.ts` stores only timestamps: `startedAt`, `pausedAt` and accumulated pause, plus the current phase index. It derives remaining time from the clock on every tick, so the timer stays correct after a reload, a hidden tab, or a sleeping laptop. The state is saved in `meta.live`. Participation is never written by the timer. It is saved only when the teacher confirms it on the Record participation page.

## Design decisions

- **No Recharts.** The dashboard and reports use tables, stat tiles and simple bars. Leaving Recharts out keeps the file smaller and the printouts cleaner. It can be added later without changing the data layer.
- **Tailwind v4 theme tokens** carry the specified palette (navy `#24364B`, slate, sage, blue, amber, borders `#E4E8E5`, text `#263238`). The light theme is the default and a dark theme is available. Cards use a small radius and borders rather than shadows or gradients.
- **Accessibility.**
  - Grid cells are buttons with full aria-labels: group, rotation, station, locked, conflict.
  - Conflicts use an icon and text as well as color.
  - Drag-and-drop has a keyboard equivalent through the cell editor's swap option.
  - Dialogs trap focus and close with Escape.
- **Print.** Reports render as `article.report-page` on screen and print as US Letter pages with a CSS page counter footer. The browser's own headers and footers should be off, and the guide says so.

## Release checklist

1. Run `npm run package`. It fails if typecheck, tests or packaging checks fail.
2. Run `node e2e/run-e2e.mjs dist/Small-Group-Rotation-Manager/SmallGroupRotationManager.html`.
3. Review `dist/Small-Group-Rotation-Manager/*.pdf` and the ZIP size (limit 20 MB).
4. Update `docs/CHANGELOG.txt` and `APP_VERSION` in `src/lib/backup.ts` (and `package.json`) for new versions.
