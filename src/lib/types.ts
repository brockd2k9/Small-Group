// Domain model for Small Group Rotation Manager.
//
// Conventions
// - Dates are local calendar dates "YYYY-MM-DD"; timestamps are ISO strings.
// - Times of day are "HH:MM" (24-hour) strings; display format is a setting.
// - Every user record may carry isSample: true (fictional demonstration data).

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const WEEKDAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const SCHOOL_DAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export interface TimeRange {
  start: string; // HH:MM
  end: string; // HH:MM
}

interface Base {
  id: string;
  createdAt: string;
  updatedAt: string;
  isSample?: boolean;
}

export interface Student extends Base {
  firstName: string;
  lastName: string;
  studentCode?: string; // optional school student ID
  grade: string;
  notes?: string;
  status: 'active' | 'archived';
}

export interface Group extends Base {
  name: string;
  color: string; // hex
  studentIds: string[];
  subject?: string;
  targetSkill?: string;
  notes?: string;
  preferredStationId?: string;
  preferredMinutes?: number;
}

export type StationType = 'teacher-led' | 'independent' | 'partner' | 'technology' | 'small-group' | 'other';

export interface Station extends Base {
  name: string;
  description?: string;
  subject?: string;
  capacity: number; // maximum students at one time
  location?: string;
  type: StationType;
  materials?: string;
  /** Days the station can be used. Empty means every day. */
  availableDays: Weekday[];
  /** Time windows the station can be used. Empty means all day. */
  availableTimes: TimeRange[];
  /** Station needs an adult (teacher, interventionist, aide) for the whole rotation. */
  teacherLed: boolean;
  /** When set, only this staff member can lead the station. */
  staffId?: string;
  /** More than one group may use the station in the same rotation (capacity still applies). */
  allowSharing: boolean;
  active: boolean;
}

export interface Staff extends Base {
  name: string;
  role?: string;
}

export type BlockKind = 'rotation' | 'transition' | 'break' | 'lunch' | 'unavailable';

export interface TimeBlock {
  id: string;
  kind: BlockKind;
  start: string;
  end: string;
  label?: string;
}

export type RuleType =
  | 'require-station' // a group (or every group) must visit a station
  | 'require-teacher-led' // a group (or every group) must receive a teacher-led session
  | 'avoid-station' // a group must not use a station
  | 'separate-groups' // two groups must not share a station in the same rotation
  | 'station-days'; // a station may only be used on selected days (in this schedule)

export type RuleStrength = 'required' | 'preferred';

export interface ScheduleRule {
  id: string;
  type: RuleType;
  strength: RuleStrength;
  /** Target group; "all" means every group in the schedule. */
  groupId?: string | 'all';
  otherGroupId?: string;
  stationId?: string;
  days?: Weekday[];
}

export interface StaffAvailability {
  staffId: string;
  /** Times this person is NOT available during the schedule. */
  unavailable: TimeRange[];
}

export interface Assignment {
  groupId: string;
  blockId: string; // rotation block
  stationId: string | null;
  activity?: string;
  locked?: boolean;
}

export type RepeatPolicy = 'never' | 'avoid' | 'allow';

export interface Schedule extends Base {
  name: string;
  description?: string;
  /** Days this schedule is normally used on (recurring weekly). */
  days: Weekday[];
  startTime: string;
  endTime: string;
  blocks: TimeBlock[];
  groupIds: string[];
  stationIds: string[];
  staff: StaffAvailability[];
  rules: ScheduleRule[];
  repeatPolicy: RepeatPolicy;
  /** Prefer each group's preferred station when possible. */
  usePreferredStations: boolean;
  assignments: Assignment[];
  /** Copy of the most recent automatic result, for "Reset to generated". */
  generated?: Assignment[] | null;
  generatedAt?: string | null;
  templateId?: string;
}

/** A week plan maps weekdays to schedules. weekStart "default" is the recurring week. */
export interface WeekPlan extends Base {
  weekStart: string; // 'default' or ISO date of the week's Monday
  days: Partial<Record<Weekday, string | null>>; // scheduleId
  notes?: string;
}

export type ParticipationStatus = 'completed' | 'absent' | 'missed' | 'rescheduled';
export const PARTICIPATION_STATUSES: ParticipationStatus[] = ['completed', 'absent', 'missed', 'rescheduled'];

export interface StudentParticipation {
  studentId: string;
  status: ParticipationStatus | null; // null = not recorded yet
  note?: string;
}

/** One group's time at one station in one rotation on one date. */
export interface SessionRecord extends Base {
  date: string;
  scheduleId?: string;
  scheduleName: string;
  groupId?: string;
  groupName: string;
  stationId?: string | null;
  stationName: string;
  blockId?: string;
  rotationLabel: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  students: StudentParticipation[];
  notes?: string;
  source: 'live' | 'manual';
}

export interface TemplateStation {
  key: string;
  name: string;
  type: StationType;
  capacity: number;
  teacherLed: boolean;
  allowSharing: boolean;
  description?: string;
}

export interface TemplateConfig {
  startTime: string;
  blocks: Omit<TimeBlock, 'id'>[];
  groupCount: number;
  stations: TemplateStation[];
  rules: { type: RuleType; strength: RuleStrength; stationKey?: string }[];
  repeatPolicy: RepeatPolicy;
}

export interface ScheduleTemplate extends Base {
  name: string;
  description?: string;
  builtIn?: boolean;
  config: TemplateConfig;
}

export interface ActivityEntry {
  id: string;
  at: string;
  text: string;
  href?: string;
}

export type TimeFormat = '12h' | '24h';
export type DateFormat = 'MMM D, YYYY' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';

export interface AppSettings {
  teacherName: string;
  schoolName: string;
  academicYear: string;
  defaultRotationMinutes: number;
  defaultTransitionMinutes: number;
  defaultStationCapacity: number;
  groupColors: string[];
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  weekStart: 'monday' | 'sunday';
  theme: 'light' | 'dark' | 'system';
  print: {
    showSchoolName: boolean;
    showTeacherName: boolean;
    includeNotes: boolean;
    showStudentNames: boolean;
  };
  timer: {
    sound: boolean;
    autoAdvance: boolean;
    warningSeconds: number;
  };
  backupReminderDays: number;
  onboardingComplete: boolean;
  sidebarCollapsed: boolean;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}
