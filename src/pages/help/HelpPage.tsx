import { useMemo, useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { Card, EmptyState, PageHeader, SearchInput } from '../../components/ui';
import { APP_VERSION } from '../../lib/backup';

interface Topic {
  id: string;
  title: string;
  body: ReactNode;
  text: string; // plain text for search
}

const P = ({ children }: { children: ReactNode }) => <p className="mt-2 text-[13.5px] leading-relaxed text-ink">{children}</p>;
const L = ({ items }: { items: ReactNode[] }) => (
  <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink">
    {items.map((i, k) => (
      <li key={k}>{i}</li>
    ))}
  </ul>
);

const SECTIONS: { group: string; topics: Topic[] }[] = [
  {
    group: 'Getting started',
    topics: [
      {
        id: 'start',
        title: 'A typical workflow',
        text: 'setup first steps add students groups stations schedule generate planner live record participation backup',
        body: (
          <L
            items={[
              'Add your students (Students > Add student, or Import CSV). Only a first name and grade are required.',
              'Create groups and add students to them (Groups). A student can be in more than one group.',
              'Create your stations (Stations): capacity, availability, and whether an adult must lead it.',
              'Select New schedule, start blank or from a template, then work through the six builder steps and select Generate schedule.',
              'Choose which schedule runs on each day in the Weekly Planner.',
              'Run the day from Live Rotations and open the Classroom display on your projector.',
              'After the rotations, record participation. Nothing is recorded until you confirm it.',
              'Download a backup file regularly (Settings > Data & backups).',
            ]}
          />
        ),
      },
      {
        id: 'sample',
        title: 'Sample data',
        text: 'sample demo fictional example remove load',
        body: <P>Sample data is 20 fictional students, 4 groups, 5 stations, two schedules, a recurring week and six days of past sessions including absent, missed and rescheduled examples. Every sample record is labeled "Sample". Load or remove it in Settings &gt; Data &amp; backups; removing it never touches your own records.</P>,
      },
      {
        id: 'saving',
        title: 'How saving works',
        text: 'autosave save saved last saved indicator storage browser',
        body: <P>Every change is saved automatically as you make it, in this browser on this computer. The top bar shows when the last change was saved. A local recovery copy is also kept and offered automatically if the main storage is ever found empty.</P>,
      },
    ],
  },
  {
    group: 'Students, groups and stations',
    topics: [
      {
        id: 'students',
        title: 'Adding and importing students',
        text: 'student add import csv spreadsheet archive restore delete grade search',
        body: (
          <L
            items={[
              'Students > Add student. First name and grade are required; last name, student ID and notes are optional.',
              'Import CSV accepts columns First Name, Last Name, Grade, Student ID, Group and Notes (download the template from the import dialog). Students already present with the same ID, or the same name and grade, are skipped. Group names that do not exist yet are created.',
              'Archive a student who leaves: they stay in history and reports but are left out of schedules and capacity counts. Restore them at any time. Only archived students can be deleted.',
            ]}
          />
        ),
      },
      {
        id: 'groups',
        title: 'Groups',
        text: 'group color subject target skill preferred station duration duplicate roster print',
        body: <P>A group has a name, color, students, and optional subject, target skill, notes, preferred station and preferred duration. The preferred station is used by the scheduler as a preference when the schedule allows it. Duplicate a group to copy its settings and students. Print a roster from the group's page or from Reports.</P>,
      },
      {
        id: 'stations',
        title: 'Stations, capacity and teacher-led stations',
        text: 'station capacity teacher led adult share sharing available days times location materials inactive',
        body: (
          <L
            items={[
              'Capacity is the most students who can be at the station at once. The scheduler never places more students than this.',
              'Teacher-led stations need an adult for the whole rotation. One adult cannot lead two stations at the same time. You can also tie a station to one specific adult.',
              '"Groups may share" lets two or more groups be at the station in the same rotation, as long as capacity allows. Without it, a station hosts one group at a time.',
              'Available days and time windows limit when the station can be used. Inactive stations are not offered to schedules.',
            ]}
          />
        ),
      },
    ],
  },
  {
    group: 'Building schedules',
    topics: [
      {
        id: 'builder',
        title: 'The six builder steps',
        text: 'schedule builder steps setup timeline groups stations teachers rules grid',
        body: (
          <L
            items={[
              'Setup: name, days the schedule runs, start and end time.',
              'Timeline: generate evenly spaced rotations with transitions, add breaks, lunch or unavailable times, or edit blocks individually for uneven lengths.',
              'Groups & stations: which groups rotate and which stations they can use.',
              'Teachers: which adults are available, and times they are not.',
              'Rules & priorities: repeat policy, preferred stations and rules such as "every group gets a teacher-led session".',
              'Schedule: generate, adjust by hand, lock cells, print or export.',
            ]}
          />
        ),
      },
      {
        id: 'rules',
        title: 'Rules: required versus preferred',
        text: 'rule required preferred priority must visit avoid separate groups station days repeat never avoid allow',
        body: <P>A required rule is never broken: if the scheduler cannot meet every required rule, it says so instead of producing a schedule that quietly breaks one. A preferred rule is met when possible. The repeat policy controls whether a group may visit the same station twice in one day: Never, Avoid when possible, or Allow.</P>,
      },
      {
        id: 'generate',
        title: 'How the scheduler works',
        text: 'generate algorithm automatic scheduler constraint same result deterministic fill empty regenerate',
        body: (
          <>
            <P>The scheduler searches for an arrangement that meets every hard limit (capacity, availability, sharing, adults, locks, required rules and the repeat policy) and then improves it for your preferences. It is deterministic: the same setup always gives the same result.</P>
            <P>Generate (or Regenerate) rebuilds every unlocked cell. Fill empty cells keeps everything already placed and fills only the gaps.</P>
          </>
        ),
      },
      {
        id: 'infeasible',
        title: '"No schedule can meet every required rule"',
        text: 'infeasible cannot impossible conflict explanation why suggestions fix too many groups not enough stations adults time',
        body: (
          <>
            <P>The explanation names the groups, stations and times involved, for example more groups than usable stations in a rotation, more students than seats, or more teacher-led stations than available adults. Below it are changes the scheduler tested one at a time and confirmed would allow a valid schedule, such as making a rule preferred, allowing repeats, or unlocking a specific cell.</P>
            <P>The grid then shows the closest arrangement found, with locked cells kept and cells left empty rather than breaking a rule. It is clearly marked as not valid.</P>
          </>
        ),
      },
      {
        id: 'grid',
        title: 'Editing the grid by hand',
        text: 'grid drag drop swap click edit lock undo redo reset generated clear conflict highlight keyboard',
        body: (
          <L
            items={[
              'Drag a cell onto another to swap them. Without a mouse, select a cell and use "Swap with another group in this rotation".',
              'Select a cell to choose its station, add an activity, or lock it. Locked cells are kept exactly when you regenerate.',
              'Undo and Redo (Ctrl+Z, Ctrl+Y) cover every grid change in this visit. Reset to generated returns to the last automatic result.',
              'Cells with conflicts have a red outline and a warning icon; warnings are amber. Select a conflict in the list to highlight the cells it affects.',
              'Hand edits are checked against every rule immediately. A schedule is called valid only when every cell is filled and nothing is broken.',
            ]}
          />
        ),
      },
      {
        id: 'templates',
        title: 'Templates',
        text: 'template sample configuration save reuse four five six group intervention',
        body: <P>New schedule offers seven sample configurations (examples, not recommended models) and any templates you saved. A template stores the timeline, stations and whole-class rules; stations are matched to yours by name, and missing ones can be created for you. Save any schedule as a template from its Schedule step. Manage templates in Settings &gt; Templates.</P>,
      },
    ],
  },
  {
    group: 'Planning and running the day',
    topics: [
      {
        id: 'planner',
        title: 'Weekly Planner',
        text: 'weekly planner week recurring copy day duplicate previous next week edit day',
        body: (
          <L
            items={[
              'The recurring week applies to every week. A specific week can change any day; other days follow the recurring week.',
              'If neither sets a day, the schedule whose own days include that weekday is used.',
              '"Copy to…" copies a day’s schedule to another day. "Edit day" makes an independent copy of the schedule for that day only.',
              'Duplicate previous week, Copy to next week and Save as recurring week work on whole weeks.',
            ]}
          />
        ),
      },
      {
        id: 'live',
        title: 'Live Rotations and the classroom display',
        text: 'live timer countdown start pause resume next previous restart end full screen display projector sound auto advance',
        body: (
          <>
            <P>Set up a session for a date and schedule, then press Start. The timer is calculated from the clock, so it stays correct if you switch tabs, sleep the computer or close and reopen the app. Pause, resume, skip, go back, restart the current rotation or end the session at any time.</P>
            <P>Classroom display shows the countdown, the time, where every group is now and where they go next, in large type. Use Full screen on a projector. Keyboard: Space starts or pauses, the arrow keys move between rotations, Escape returns to the controls.</P>
          </>
        ),
      },
      {
        id: 'participation',
        title: 'Recording participation',
        text: 'record participation completed absent missed rescheduled attendance confirm',
        body: <P>Nothing is recorded automatically when the timer ends. After a session, open Record participation, choose a status for each student (Completed, Absent, Missed or Rescheduled), and select Save. "Mark everyone not yet set as completed" fills in the rest only after you confirm. Rotations already recorded for that date are shown read-only and can be edited in Session History.</P>,
      },
      {
        id: 'missed',
        title: 'Following up on missed rotations',
        text: 'missed absent make up rescheduled review follow up',
        body: <P>Session History &gt; Missed rotations lists every absent or missed student. Mark one "rescheduled" once they make it up. The Missed rotations report prints the same list with a check box column.</P>,
      },
    ],
  },
  {
    group: 'Reports and data',
    topics: [
      {
        id: 'reports',
        title: 'Printing reports',
        text: 'report print pdf daily weekly roster participation station usage missed history letter page numbers',
        body: <P>Reports offers seven reports: daily schedule, weekly schedule, group roster, student participation, station usage, missed rotations and session history. Each opens as a print preview on Letter paper. Choose Print or save as PDF; page numbers are added when printing. Turn off student names to print a version for posting in the room.</P>,
      },
      {
        id: 'backup',
        title: 'Backing up and restoring',
        text: 'backup restore json file move computer merge replace undo',
        body: (
          <L
            items={[
              'Settings > Data & backups > Download backup file saves everything (including settings) to one .json file.',
              'Restore checks the file before changing anything. "Add missing records" never overwrites what you have; "Replace all records" swaps everything and can be undone once.',
              'To move to a new computer, copy the app file and your latest backup, open the app there and restore the backup.',
            ]}
          />
        ),
      },
      {
        id: 'csv',
        title: 'CSV exports',
        text: 'csv excel spreadsheet export google sheets',
        body: <P>Export students, schedules and session history as CSV files for Excel, Google Sheets or Numbers. CSV files are for reporting; use a backup file to move or restore records.</P>,
      },
    ],
  },
  {
    group: 'Troubleshooting',
    topics: [
      {
        id: 'missing',
        title: 'My records are missing',
        text: 'missing records gone empty lost different browser',
        body: (
          <L
            items={[
              'Open the app in the same browser and browser profile you used before (for example Chrome, not Edge).',
              'Private or incognito windows do not keep records. Use a normal window.',
              'If browser data was cleared, the app may offer a recovery copy when it opens. Otherwise restore your most recent backup file.',
            ]}
          />
        ),
      },
      {
        id: 'storage-error',
        title: '"Local storage is not available"',
        text: 'storage error not available private incognito blocked site data',
        body: <P>The browser is blocking local storage. Use a normal (not private) Chrome or Edge window, and check that the browser is not set to block site data or clear it when closed.</P>,
      },
      {
        id: 'print',
        title: 'Printouts have extra headers or the wrong size',
        text: 'print headers footers margins paper size letter background graphics',
        body: <P>In the print dialog, open "More settings", turn off "Headers and footers", set Paper size to Letter, and turn on "Background graphics" for group colors.</P>,
      },
      {
        id: 'sound',
        title: 'The timer makes no sound',
        text: 'sound beep audio mute timer',
        body: <P>Check that Sound is on (Live Rotations or Settings &gt; Scheduling defaults) and that the computer is not muted. Browsers play sound only after you have clicked something on the page, so press Start rather than relying on a session restored from before.</P>,
      },
    ],
  },
];

export function HelpPage() {
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return SECTIONS;
    return SECTIONS.map((s) => ({ ...s, topics: s.topics.filter((x) => x.title.toLowerCase().includes(t) || x.text.includes(t)) })).filter((s) => s.topics.length);
  }, [q]);

  return (
    <>
      <PageHeader title="Help and user guide" description="How to use each part of Small Group Rotation Manager." actions={<SearchInput value={q} onChange={setQ} placeholder="Search help" className="w-64" label="Search help" />} />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Help topics" className="hidden lg:block">
          <div className="sticky top-0 space-y-4">
            {SECTIONS.map((s) => (
              <div key={s.group}>
                <p className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">{s.group}</p>
                <ul className="mt-1.5 space-y-1">
                  {s.topics.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        className="text-left text-[13px] text-soft hover:text-ink hover:underline"
                        onClick={() => {
                          const el = document.getElementById(`help-${t.id}`) as HTMLDetailsElement | null;
                          if (el) {
                            el.open = true;
                            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }
                        }}
                      >
                        {t.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        <div className="space-y-5">
          {filtered.length === 0 && (
            <div className="card">
              <EmptyState icon={CircleHelp} title="No help topics match your search" />
            </div>
          )}
          {filtered.map((s) => (
            <Card key={s.group} title={s.group} bodyClassName="p-0">
              <div className="divide-y divide-line">
                {s.topics.map((t) => (
                  <details key={t.id} id={`help-${t.id}`} className="group px-5 py-3.5" open={!!q.trim()}>
                    <summary className="cursor-pointer list-none text-[14px] font-medium text-heading marker:hidden">
                      <span className="mr-2 inline-block text-muted transition-transform group-open:rotate-90" aria-hidden>
                        ›
                      </span>
                      {t.title}
                    </summary>
                    <div className="pb-1 pl-4">{t.body}</div>
                  </details>
                ))}
              </div>
            </Card>
          ))}
          <p className="text-[12.5px] text-muted">
            Small Group Rotation Manager version {APP_VERSION}. Works offline in Google Chrome and Microsoft Edge. See the included USER-GUIDE.pdf for a printable guide.
          </p>
        </div>
      </div>
    </>
  );
}
