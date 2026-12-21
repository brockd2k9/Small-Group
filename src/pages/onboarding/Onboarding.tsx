import { useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarRange, ClipboardCheck, FileText, FlaskConical, HardDriveDownload, LayoutGrid, MonitorPlay, ShieldCheck, Users, WifiOff, Wand2 } from 'lucide-react';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Button, Field, Input, cx, useFieldId } from '../../components/ui';
import { AppMark } from '../../components/brand';
import { loadSampleData } from '../../lib/sample';
import { getMeta } from '../../lib/db';
import { defaultAcademicYear } from '../../lib/defaults';
import { ensureDefaultStaff } from '../../lib/repo';
import { todayISO } from '../../lib/dates';
import { APP_VERSION } from '../../lib/backup';

const FEATURES = [
  { icon: Users, title: 'Students and groups', text: 'Rosters, multi-group membership and CSV import.' },
  { icon: LayoutGrid, title: 'Stations', text: 'Capacity, availability, and which stations need an adult.' },
  { icon: Wand2, title: 'Automatic scheduling', text: 'Builds rotations that respect every rule, or explains exactly why it cannot.' },
  { icon: CalendarRange, title: 'Weekly planner', text: 'Choose the schedule for each day; copy days and weeks.' },
  { icon: MonitorPlay, title: 'Live classroom display', text: 'Big countdown and where each group goes next.' },
  { icon: ClipboardCheck, title: 'Participation and reports', text: 'Record who completed each rotation and print seven reports.' },
];

export function Onboarding() {
  const { settings, update } = useSettings();
  const { toast } = useUi();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(settings.teacherName);
  const [school, setSchool] = useState(settings.schoolName);
  const [year, setYear] = useState(settings.academicYear || defaultAcademicYear());
  const [busy, setBusy] = useState(false);
  const ids = { name: useFieldId('n'), school: useFieldId('s'), year: useFieldId('y') };

  const saveDetails = () => update({ teacherName: name.trim(), schoolName: school.trim(), academicYear: year.trim() });

  const finish = async (withSample: boolean) => {
    setBusy(true);
    try {
      await saveDetails();
      if (name.trim()) await ensureDefaultStaff(name.trim());
      if (withSample && !(await getMeta('sampleLoaded', false))) {
        const n = await loadSampleData(todayISO());
        toast(`Sample data loaded (${n} fictional records). Remove it anytime in Settings > Data & backups.`);
      }
      await update({ onboardingComplete: true });
      navigate('/dashboard', { replace: true });
    } catch (e) {
      toast(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`, 'error');
      setBusy(false);
    }
  };

  const skip = async () => {
    await update({ onboardingComplete: true });
    navigate('/dashboard', { replace: true });
  };

  const steps = ['Welcome', 'Your details', 'Privacy and backups', 'Get started'];

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4 sm:p-8">
      <div className="card w-full max-w-3xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <AppMark size={36} />
            <div className="leading-tight">
              <p className="font-semibold text-heading">Small Group Rotation Manager</p>
              <p className="text-[12px] text-muted">Version {APP_VERSION}</p>
            </div>
          </div>
          <button type="button" onClick={skip} className="text-[13px] font-medium text-muted hover:text-ink hover:underline">
            Skip introduction
          </button>
        </div>

        <ol className="flex gap-1 px-6 pt-5" aria-label="Introduction steps">
          {steps.map((s, i) => (
            <li key={s} className="flex-1" aria-current={i === step ? 'step' : undefined}>
              <div className={cx('h-1 rounded-full', i <= step ? 'bg-primary' : 'bg-surface-3')} />
              <p className={cx('mt-1.5 hidden text-[11.5px] sm:block', i === step ? 'font-medium text-heading' : 'text-muted')}>{s}</p>
            </li>
          ))}
        </ol>

        <div className="min-h-[360px] px-6 py-6">
          {step === 0 && (
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-heading">Welcome</h1>
              <p className="mt-2 max-w-2xl text-[14.5px] text-soft">Plan small-group rotations without the spreadsheet. Set up your groups and stations, let the scheduler build a rotation that fits your rules, then run it with a classroom timer. Everything stays on this computer.</p>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {FEATURES.map((f) => (
                  <div key={f.title} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-blue-soft text-blue-ink">
                      <f.icon size={16} aria-hidden />
                    </span>
                    <div>
                      <p className="text-[14px] font-medium text-heading">{f.title}</p>
                      <p className="text-[13px] text-muted">{f.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h1 className="text-xl font-semibold text-heading">Your details</h1>
              <p className="mt-1 text-[13.5px] text-muted">Optional. Your name is added as the first adult who can lead teacher-led stations, and can appear on printouts. Change it later in Settings.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <Field label="Your name" htmlFor={ids.name}>
                  <Input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ms. Lopez" maxLength={80} />
                </Field>
                <Field label="School" htmlFor={ids.school}>
                  <Input id={ids.school} value={school} onChange={(e) => setSchool(e.target.value)} maxLength={80} />
                </Field>
                <Field label="School year" htmlFor={ids.year}>
                  <Input id={ids.year} value={year} onChange={(e) => setYear(e.target.value)} maxLength={20} />
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <h1 className="text-xl font-semibold text-heading">Privacy and backups</h1>
              <div className="mt-5 space-y-4">
                {[
                  { icon: WifiOff, title: 'Works offline, stores data locally', text: 'Everything is saved automatically in this browser on this computer. Nothing is sent over the internet, and there is no account.' },
                  { icon: HardDriveDownload, title: 'Download backups regularly', text: 'Records can be erased if browser data is cleared. Use Settings > Data & backups to download a backup file; the app reminds you.' },
                  { icon: ShieldCheck, title: 'Follow your school’s policies', text: 'Check your school or district’s rules for student information before entering it. A first name and grade are enough; initials work too.' },
                  { icon: FileText, title: 'Use the same browser', text: 'Open the app in the same browser (Google Chrome or Microsoft Edge) each time to see your records. Records move between computers only through backup files.' },
                ].map((it) => (
                  <div key={it.title} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-ink">
                      <it.icon size={16} aria-hidden />
                    </span>
                    <div>
                      <p className="text-[14px] font-medium text-heading">{it.title}</p>
                      <p className="text-[13.5px] text-soft">{it.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h1 className="text-xl font-semibold text-heading">How would you like to start?</h1>
              <p className="mt-1 text-[13.5px] text-muted">You can load or remove sample data later in Settings.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <button type="button" disabled={busy} onClick={() => finish(false)} className="card flex flex-col items-start p-5 text-left transition-colors hover:border-primary hover:bg-surface-2 disabled:opacity-60">
                  <Users size={20} className="text-blue-ink" aria-hidden />
                  <p className="mt-3 font-semibold text-heading">Start with my own class</p>
                  <p className="mt-1 text-[13px] text-muted">Begin empty. The dashboard walks you through students, groups, stations and your first schedule.</p>
                </button>
                <button type="button" disabled={busy} onClick={() => finish(true)} className="card flex flex-col items-start p-5 text-left transition-colors hover:border-primary hover:bg-surface-2 disabled:opacity-60">
                  <FlaskConical size={20} className="text-amber-ink" aria-hidden />
                  <p className="mt-3 font-semibold text-heading">Explore with sample data</p>
                  <p className="mt-1 text-[13px] text-muted">20 fictional students in 4 groups, 5 stations, two schedules and past sessions. Clearly labeled and removable in one step.</p>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-surface-2 px-6 py-3">
          <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            Back
          </Button>
          {step < 3 && (
            <Button
              variant="primary"
              iconRight={ArrowRight}
              onClick={async () => {
                if (step === 1) await saveDetails();
                setStep((s) => s + 1);
              }}
            >
              Continue
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
