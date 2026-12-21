import type { AppSettings, ScheduleTemplate, StationType, TemplateConfig } from './types';

export const GROUP_COLORS = ['#6C8FB3', '#78947E', '#D3A65A', '#B4534A', '#8A6FA8', '#4F8A8B', '#C07A4E', '#5B6B7F'];

export function defaultSettings(): AppSettings {
  return {
    teacherName: '',
    schoolName: '',
    academicYear: defaultAcademicYear(),
    defaultRotationMinutes: 20,
    defaultTransitionMinutes: 5,
    defaultStationCapacity: 6,
    groupColors: [...GROUP_COLORS],
    timeFormat: '12h',
    dateFormat: 'MMM D, YYYY',
    weekStart: 'monday',
    theme: 'light',
    print: { showSchoolName: true, showTeacherName: true, includeNotes: true, showStudentNames: true },
    timer: { sound: true, autoAdvance: true, warningSeconds: 60 },
    backupReminderDays: 7,
    onboardingComplete: false,
    sidebarCollapsed: false,
  };
}

export function defaultAcademicYear(d = new Date()): string {
  const y = d.getFullYear();
  return d.getMonth() >= 6 ? `${y}–${y + 1}` : `${y - 1}–${y}`;
}

export const STATION_TYPES: { value: StationType; label: string }[] = [
  { value: 'teacher-led', label: 'Teacher-led' },
  { value: 'small-group', label: 'Small-group instruction' },
  { value: 'independent', label: 'Independent' },
  { value: 'partner', label: 'Partner work' },
  { value: 'technology', label: 'Technology' },
  { value: 'other', label: 'Other' },
];

export function stationTypeLabel(t: StationType) {
  return STATION_TYPES.find((x) => x.value === t)?.label ?? t;
}

export const GRADES = ['Pre-K', 'K', '1', '2', '3', '4', '5', '6', '7', '8', 'Other'];

export const SUBJECTS = ['Reading', 'Math', 'Writing', 'Phonics', 'Science', 'Social Studies', 'Language', 'Other'];

// ---------------------------------------------------------------- Built-in templates
// These are sample configurations to start from. They are not recommended or
// required instructional models; every value can be changed after applying.

const T = '2026-01-01T00:00:00.000Z';

function rot(start: string, count: number, minutes: number, transition: number) {
  const blocks: TemplateConfig['blocks'] = [];
  let t = toMin(start);
  for (let i = 1; i <= count; i++) {
    blocks.push({ kind: 'rotation', start: hm(t), end: hm(t + minutes), label: `Rotation ${i}` });
    t += minutes;
    if (i < count && transition > 0) {
      blocks.push({ kind: 'transition', start: hm(t), end: hm(t + transition), label: 'Transition' });
      t += transition;
    }
  }
  return blocks;
}
function toMin(s: string) {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}
function hm(n: number) {
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

const teacherTable = { key: 'teacher', name: 'Teacher Table', type: 'teacher-led' as const, capacity: 6, teacherLed: true, allowSharing: false, description: 'Small-group instruction with the teacher.' };
const reading = { key: 'reading', name: 'Independent Reading', type: 'independent' as const, capacity: 6, teacherLed: false, allowSharing: false };
const writing = { key: 'writing', name: 'Writing Center', type: 'independent' as const, capacity: 6, teacherLed: false, allowSharing: false };
const tech = { key: 'tech', name: 'Technology', type: 'technology' as const, capacity: 6, teacherLed: false, allowSharing: false };
const listening = { key: 'listening', name: 'Listening Center', type: 'independent' as const, capacity: 6, teacherLed: false, allowSharing: false };
const partner = { key: 'partner', name: 'Partner Work', type: 'partner' as const, capacity: 6, teacherLed: false, allowSharing: false };
const math = { key: 'math', name: 'Math Practice', type: 'independent' as const, capacity: 6, teacherLed: false, allowSharing: false };

export const BUILT_IN_TEMPLATES: ScheduleTemplate[] = [
  {
    id: 'tpl-four-group',
    name: 'Four-group classroom',
    description: 'Four groups rotate through four stations (20 minutes each, 5-minute transitions). Every group meets at the Teacher Table once.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: { startTime: '09:00', blocks: rot('09:00', 4, 20, 5), groupCount: 4, stations: [teacherTable, reading, writing, tech], rules: [{ type: 'require-teacher-led', strength: 'required' }], repeatPolicy: 'never' },
  },
  {
    id: 'tpl-five-group',
    name: 'Five-group classroom',
    description: 'Five groups and five stations (18 minutes each, 3-minute transitions), with one Teacher Table session per group.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: { startTime: '09:00', blocks: rot('09:00', 5, 18, 3), groupCount: 5, stations: [teacherTable, reading, writing, tech, listening], rules: [{ type: 'require-teacher-led', strength: 'required' }], repeatPolicy: 'never' },
  },
  {
    id: 'tpl-six-group',
    name: 'Six-group classroom',
    description: 'Six groups and six stations in shorter 15-minute rotations with 3-minute transitions.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: { startTime: '09:00', blocks: rot('09:00', 6, 15, 3), groupCount: 6, stations: [teacherTable, reading, writing, tech, listening, partner], rules: [{ type: 'require-teacher-led', strength: 'required' }], repeatPolicy: 'never' },
  },
  {
    id: 'tpl-reading-intervention',
    name: 'Reading intervention schedule',
    description: 'Three small groups (20 minutes each): teacher-led instruction, fluency practice with a partner, and word work.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: {
      startTime: '10:00',
      blocks: rot('10:00', 3, 20, 2),
      groupCount: 3,
      stations: [
        { ...teacherTable, capacity: 5 },
        { key: 'fluency', name: 'Fluency Practice', type: 'partner', capacity: 6, teacherLed: false, allowSharing: false },
        { key: 'wordwork', name: 'Word Work', type: 'independent', capacity: 6, teacherLed: false, allowSharing: false },
      ],
      rules: [{ type: 'require-teacher-led', strength: 'required' }],
      repeatPolicy: 'never',
    },
  },
  {
    id: 'tpl-math-intervention',
    name: 'Math intervention schedule',
    description: 'Three groups in 15-minute rotations: teacher-led math, math practice and math games.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: {
      startTime: '13:00',
      blocks: rot('13:00', 3, 15, 2),
      groupCount: 3,
      stations: [{ ...teacherTable, name: 'Math Teacher Table', key: 'mathteacher' }, math, { key: 'mathgames', name: 'Math Games', type: 'partner', capacity: 6, teacherLed: false, allowSharing: false }],
      rules: [{ type: 'require-teacher-led', strength: 'required' }],
      repeatPolicy: 'never',
    },
  },
  {
    id: 'tpl-independent',
    name: 'Independent station rotation',
    description: 'Four independent stations with no teacher-led station, for days when the teacher circulates or assesses.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: { startTime: '09:00', blocks: rot('09:00', 4, 15, 3), groupCount: 4, stations: [reading, math, writing, tech], rules: [], repeatPolicy: 'avoid' },
  },
  {
    id: 'tpl-teacher-led',
    name: 'Teacher-led rotation (two adults)',
    description: 'Two teacher-led tables plus two independent stations. Needs two adults (for example a teacher and an assistant); add the second adult on the Teachers step. With one adult, the scheduler explains that there are not enough stations.',
    builtIn: true,
    createdAt: T,
    updatedAt: T,
    config: {
      startTime: '09:00',
      blocks: rot('09:00', 4, 20, 5),
      groupCount: 4,
      stations: [teacherTable, { key: 'support', name: 'Support Table', type: 'small-group', capacity: 6, teacherLed: true, allowSharing: false, description: 'Led by a second adult.' }, reading, tech],
      rules: [{ type: 'require-teacher-led', strength: 'required' }],
      repeatPolicy: 'avoid',
    },
  },
];
