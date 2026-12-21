import { useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Download, FileUp, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useGroups, useStudents } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate, withQuery } from '../../app/router';
import { Avatar, Badge, Button, Card, EmptyState, IconButton, Modal, Notice, PageHeader, SampleBadge, SearchInput, Segmented, Select, Spinner } from '../../components/ui';
import { GroupChip } from '../../components/domain';
import { StudentForm } from './StudentForm';
import type { Student } from '../../lib/types';
import { deleteStudent, fullName, importStudents, setStudentStatus } from '../../lib/repo';
import { studentsCsv } from '../../lib/exports';
import { downloadText, readFileText } from '../../lib/download';
import { parseStudentCsv, STUDENT_CSV_TEMPLATE, type ParsedImport } from '../../lib/csvImport';
import { todayISO } from '../../lib/dates';

type Filter = 'active' | 'archived' | 'ungrouped' | 'all';

export function StudentsPage({ query }: { query: URLSearchParams }) {
  const students = useStudents();
  const groups = useGroups();
  const { toast, confirm } = useUi();
  useSettings();
  const [search, setSearch] = useState('');
  const [grade, setGrade] = useState('');
  const [sort, setSort] = useState<'az' | 'za' | 'first'>('az');
  const filter = (query.get('filter') as Filter) || 'active';
  const [editing, setEditing] = useState<Student | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const creating = query.get('new') === '1';

  const grouped = useMemo(() => new Set((groups ?? []).flatMap((g) => g.studentIds)), [groups]);
  const list = useMemo(() => {
    if (!students) return [];
    const q = search.trim().toLowerCase();
    let out = students.filter((s) => {
      if (filter === 'active' && s.status !== 'active') return false;
      if (filter === 'archived' && s.status !== 'archived') return false;
      if (filter === 'ungrouped' && (s.status !== 'active' || grouped.has(s.id))) return false;
      if (grade && s.grade !== grade) return false;
      if (q && !`${s.firstName} ${s.lastName} ${s.studentCode ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    out = [...out].sort((a, b) => (sort === 'first' ? a.firstName.localeCompare(b.firstName) || a.lastName.localeCompare(b.lastName) : a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)));
    if (sort === 'za') out.reverse();
    return out;
  }, [students, search, filter, grade, sort, grouped]);

  if (!students || !groups) return <Spinner />;
  const grades = [...new Set(students.map((s) => s.grade))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const counts = { active: students.filter((s) => s.status === 'active').length, archived: students.filter((s) => s.status === 'archived').length };

  const remove = async (s: Student) => {
    const ok = await confirm({ title: 'Delete student permanently?', message: <>This removes <strong>{fullName(s)}</strong> from all groups and from recorded participation. This cannot be undone (unless you restore a backup).</>, confirmLabel: 'Delete permanently', tone: 'danger' });
    if (!ok) return;
    await deleteStudent(s.id);
    toast('Student deleted');
  };

  return (
    <div>
      <PageHeader
        title="Students"
        description="Your class roster. Students can belong to several groups."
        actions={
          <>
            <Button icon={FileUp} onClick={() => setImportOpen(true)}>
              Import CSV
            </Button>
            <Button icon={Download} disabled={!students.length} onClick={() => downloadText(studentsCsv(students, groups), `students-${todayISO()}.csv`, 'text/csv')}>
              Export CSV
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => navigate('/students?new=1')}>
              Add student
            </Button>
          </>
        }
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by name or ID" className="w-full sm:w-64" label="Search students" />
          <Select value={grade} onChange={(e) => setGrade(e.target.value)} className="w-auto" aria-label="Filter by grade">
            <option value="">All grades</option>
            {grades.map((g) => (
              <option key={g} value={g}>
                {g === 'K' ? 'Kindergarten' : /^\d+$/.test(g) ? `Grade ${g}` : g}
              </option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="w-auto" aria-label="Sort">
            <option value="az">Last name A–Z</option>
            <option value="za">Last name Z–A</option>
            <option value="first">First name A–Z</option>
          </Select>
          <div className="ml-auto">
            <Segmented<Filter>
              label="Show"
              size="sm"
              value={filter}
              onChange={(v) => navigate(withQuery('/students', { filter: v === 'active' ? undefined : v }), { replace: true })}
              options={[
                { value: 'active', label: `Active (${counts.active})` },
                { value: 'ungrouped', label: 'No group' },
                { value: 'archived', label: `Archived (${counts.archived})` },
                { value: 'all', label: 'All' },
              ]}
            />
          </div>
        </div>
        {!students.length ? (
          <EmptyState icon={Users} title="No students yet" action={<div className="flex gap-2"><Button variant="primary" icon={Plus} onClick={() => navigate('/students?new=1')}>Add student</Button><Button icon={FileUp} onClick={() => setImportOpen(true)}>Import CSV</Button></div>}>
            Add students one at a time or import a class list from a spreadsheet saved as CSV.
          </EmptyState>
        ) : !list.length ? (
          <EmptyState icon={Users} title="No students match" compact>
            Try a different search or filter.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Grade</th>
                  <th>Groups</th>
                  <th>Status</th>
                  <th className="w-px">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => {
                  const sg = groups.filter((g) => g.studentIds.includes(s.id));
                  return (
                    <tr key={s.id} className="row-link">
                      <td>
                        <a href={`#/students/${s.id}`} className="flex items-center gap-3">
                          <Avatar text={(s.firstName[0] ?? '') + (s.lastName[0] ?? '')} sample={s.isSample} />
                          <span>
                            <span className="font-medium text-heading hover:underline">{fullName(s)}</span>
                            {s.studentCode && <span className="block text-[12px] text-muted">ID {s.studentCode}</span>}
                          </span>
                          {s.isSample && <SampleBadge />}
                        </a>
                      </td>
                      <td className="text-soft">{s.grade === 'K' ? 'K' : s.grade}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {sg.length ? sg.map((g) => <GroupChip key={g.id} group={g} href={`#/groups/${g.id}`} />) : <span className="text-[13px] text-amber-ink">No group</span>}
                        </div>
                      </td>
                      <td>{s.status === 'active' ? <Badge tone="sage">Active</Badge> : <Badge>Archived</Badge>}</td>
                      <td>
                        <div className="flex justify-end gap-0.5">
                          <IconButton icon={Pencil} label={`Edit ${fullName(s)}`} onClick={() => setEditing(s)} />
                          {s.status === 'active' ? (
                            <IconButton icon={Archive} label={`Archive ${fullName(s)}`} onClick={async () => { await setStudentStatus(s.id, 'archived'); toast(`${s.firstName} archived`, 'success', { label: 'Undo', run: () => setStudentStatus(s.id, 'active') }); }} />
                          ) : (
                            <>
                              <IconButton icon={ArchiveRestore} label={`Restore ${fullName(s)}`} onClick={async () => { await setStudentStatus(s.id, 'active'); toast(`${s.firstName} restored`); }} />
                              <IconButton icon={Trash2} label={`Delete ${fullName(s)}`} onClick={() => remove(s)} />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-3 text-[12.5px] text-muted">Archived students keep their history but are left out of schedules and capacity counts. Delete is available only for archived students.</p>

      {creating && <StudentForm open onClose={() => navigate('/students', { replace: true })} />}
      {editing && <StudentForm open student={editing} onClose={() => setEditing(null)} />}
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useUi();
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    try {
      setParsed(parseStudentCsv(await readFileText(f)));
    } catch {
      setParsed({ rows: [], errors: ['The file could not be read.'], missingColumns: [] });
    }
  };

  const run = async () => {
    if (!parsed?.rows.length) return;
    setBusy(true);
    try {
      const res = await importStudents(parsed.rows);
      toast(`${res.added} student${res.added === 1 ? '' : 's'} imported${res.skipped ? `, ${res.skipped} skipped (already in your roster or incomplete)` : ''}`);
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Import students from CSV"
      description="Save your class list from Excel or Google Sheets as a CSV file. The first row must contain column headings."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!parsed?.rows.length || busy} onClick={run}>
            Import {parsed?.rows.length ? `${parsed.rows.length} student${parsed.rows.length === 1 ? '' : 's'}` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] text-ink">
          Required columns: <strong>First Name</strong> and <strong>Grade</strong>. Optional: Last Name, Student ID, Group, Notes. A Group column adds students to that group, creating it if needed. Students already in your roster are skipped, never overwritten.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => choose(e.target.files?.[0])} aria-label="CSV file" data-testid="csv-input" />
          <Button icon={FileUp} onClick={() => input.current?.click()}>
            Choose CSV file
          </Button>
          <Button variant="ghost" icon={Download} onClick={() => downloadText(STUDENT_CSV_TEMPLATE, 'student-import-template.csv', 'text/csv')}>
            Download template
          </Button>
          {fileName && <span className="text-[13px] text-muted">{fileName}</span>}
        </div>
        {parsed?.missingColumns.length ? (
          <Notice tone="red" title="Missing columns">
            The file needs these column headings: {parsed.missingColumns.join(', ')}. No students were imported.
          </Notice>
        ) : null}
        {parsed && parsed.errors.length > 0 && (
          <Notice tone="amber" title={`${parsed.errors.length} row${parsed.errors.length === 1 ? '' : 's'} will be skipped`}>
            <ul className="list-disc pl-4">
              {parsed.errors.slice(0, 6).map((e) => (
                <li key={e}>{e}</li>
              ))}
              {parsed.errors.length > 6 && <li>and {parsed.errors.length - 6} more</li>}
            </ul>
          </Notice>
        )}
        {parsed && parsed.rows.length > 0 && (
          <div className="max-h-64 overflow-auto rounded-md border border-line scroll-thin">
            <table className="table-base">
              <thead>
                <tr>
                  <th>First name</th>
                  <th>Last name</th>
                  <th>Grade</th>
                  <th>Student ID</th>
                  <th>Group</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    <td>{r.firstName}</td>
                    <td>{r.lastName}</td>
                    <td>{r.grade}</td>
                    <td>{r.studentCode}</td>
                    <td>{r.group}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsed.rows.length > 50 && <p className="px-4 py-2 text-[12px] text-muted">Showing the first 50 of {parsed.rows.length} rows.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
