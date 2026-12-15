import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Edit3,
  Eye,
  Link2,
  Phone,
  Plus,
  Trash2,
  User,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, getClassLabel, getDisplayName, getIsActive } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

interface StudentParentsRecord {
  id: string;
  studentId: string | null;
  student: ErpRow | null;
  father: ErpRow | null;
  mother: ErpRow | null;
  fatherGuardianLink: ErpRow | null;
  motherGuardianLink: ErpRow | null;
  otherGuardians: { guardian: ErpRow; parent: ErpRow | null }[];
  isStandalone?: boolean;
  standaloneParent?: ErpRow;
}

export function ParentsView() {
  const { schema } = useAuth();
  const [parents, setParents] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [guardians, setGuardians] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'both' | 'father_only' | 'mother_only' | 'unlinked'>('all');

  // Modals
  const [addOpen, setAddOpen] = useState(false);
  const [editRecord, setEditRecord] = useState<StudentParentsRecord | null>(null);
  const [viewRecord, setViewRecord] = useState<StudentParentsRecord | null>(null);
  const [deleteRecord, setDeleteRecord] = useState<StudentParentsRecord | null>(null);
  const [deleteOption, setDeleteOption] = useState<'both' | 'father' | 'mother'>('both');

  // Guardian Links modal (standalone / secondary links)
  const [selectedParentForLinks, setSelectedParentForLinks] = useState<ErpRow | null>(null);
  const [linkStudentId, setLinkStudentId] = useState('');
  const [linkRelation, setLinkRelation] = useState('Parent');
  const [linking, setLinking] = useState(false);

  // Mutation states
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Form state supporting both Father and Mother separately
  const [form, setForm] = useState({
    student_id: '',
    father_name: '',
    father_phone: '',
    father_occupation: '',
    mother_name: '',
    mother_phone: '',
    mother_occupation: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [pRes, sRes, cRes, gRes] = await Promise.all([
        client.from('parents').select('*'),
        client.from('students').select('*'),
        client.from('classes').select('*'),
        client.from('student_guardians').select('*'),
      ]);
      if (pRes.error) throw pRes.error;
      if (sRes.error) throw sRes.error;
      if (cRes.error) throw cRes.error;
      if (gRes.error) throw gRes.error;
      setParents(pRes.data ?? []);
      setStudents(sRes.data ?? []);
      setClasses(cRes.data ?? []);
      setGuardians(gRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load parent accounts'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const s of students) m.set(String(s.id), s);
    return m;
  }, [students]);

  const classMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const c of classes) m.set(String(c.id), c);
    return m;
  }, [classes]);

  // Build dual-parent records: maps each student to their separate Father and Mother records
  const records = useMemo<StudentParentsRecord[]>(() => {
    const parentMap = new Map<string, ErpRow>();
    for (const p of parents) parentMap.set(String(p.id), p);

    const studentGuardiansMap = new Map<string, ErpRow[]>();
    const linkedParentIdSet = new Set<string>();

    for (const g of guardians) {
      const sid = String(g.student_id ?? '');
      const pid = String(g.parent_id ?? '');
      if (pid) linkedParentIdSet.add(pid);
      if (!sid) continue;
      const list = studentGuardiansMap.get(sid) ?? [];
      list.push(g);
      studentGuardiansMap.set(sid, list);
    }

    const result: StudentParentsRecord[] = [];

    // 1. Students with linked guardians
    for (const [sid, gList] of studentGuardiansMap.entries()) {
      const student = studentMap.get(sid) ?? null;
      let father: ErpRow | null = null;
      let mother: ErpRow | null = null;
      let fatherGuardianLink: ErpRow | null = null;
      let motherGuardianLink: ErpRow | null = null;
      const otherGuardians: { guardian: ErpRow; parent: ErpRow | null }[] = [];

      for (const g of gList) {
        const p = parentMap.get(String(g.parent_id)) ?? null;
        const rel = String(g.relationship ?? g.relation ?? p?.relationship ?? p?.relation ?? '')
          .toLowerCase()
          .trim();
        if (rel.includes('father') || rel.includes('dad')) {
          if (!father) {
            father = p;
            fatherGuardianLink = g;
          } else {
            otherGuardians.push({ guardian: g, parent: p });
          }
        } else if (rel.includes('mother') || rel.includes('mom')) {
          if (!mother) {
            mother = p;
            motherGuardianLink = g;
          } else {
            otherGuardians.push({ guardian: g, parent: p });
          }
        } else {
          otherGuardians.push({ guardian: g, parent: p });
        }
      }

      result.push({
        id: `student_${sid}`,
        studentId: sid,
        student,
        father,
        mother,
        fatherGuardianLink,
        motherGuardianLink,
        otherGuardians,
      });
    }

    // 2. Standalone parents not linked to any student
    for (const p of parents) {
      if (!linkedParentIdSet.has(String(p.id))) {
        result.push({
          id: `standalone_${p.id}`,
          studentId: null,
          student: null,
          father: null,
          mother: null,
          fatherGuardianLink: null,
          motherGuardianLink: null,
          otherGuardians: [],
          isStandalone: true,
          standaloneParent: p,
        });
      }
    }

    // Sort: students with parents first (alphabetical), then standalone parents
    return result.sort((a, b) => {
      if (a.student && b.student) {
        return getDisplayName(a.student).localeCompare(getDisplayName(b.student));
      }
      if (a.student) return -1;
      if (b.student) return 1;
      return getDisplayName(a.standaloneParent).localeCompare(getDisplayName(b.standaloneParent));
    });
  }, [parents, guardians, studentMap]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (classFilter !== 'all') {
        if (!r.student || String(r.student.class_id ?? '') !== classFilter) return false;
      }

      if (statusFilter === 'both' && (!r.father || !r.mother)) return false;
      if (statusFilter === 'father_only' && (!r.father || r.mother)) return false;
      if (statusFilter === 'mother_only' && (!r.mother || r.father)) return false;
      if (statusFilter === 'unlinked' && !r.isStandalone) return false;

      if (!q) return true;

      const studentName = r.student ? getDisplayName(r.student) : '';
      const studentClass = r.student ? getClassLabel(classMap.get(String(r.student.class_id))) : '';
      const studentAdm = String(r.student?.admission_number ?? r.student?.sr_number ?? '');

      const fatherName = r.father ? getDisplayName(r.father) : '';
      const fatherPhone = String(r.father?.phone ?? '');
      const fatherOcc = String(r.father?.occupation ?? '');

      const motherName = r.mother ? getDisplayName(r.mother) : '';
      const motherPhone = String(r.mother?.phone ?? '');
      const motherOcc = String(r.mother?.occupation ?? '');

      const standaloneName = r.standaloneParent ? getDisplayName(r.standaloneParent) : '';
      const standalonePhone = String(r.standaloneParent?.phone ?? '');

      const hay = [
        studentName,
        studentClass,
        studentAdm,
        fatherName,
        fatherPhone,
        fatherOcc,
        motherName,
        motherPhone,
        motherOcc,
        standaloneName,
        standalonePhone,
      ]
        .join(' ')
        .toLowerCase();

      return hay.includes(q);
    });
  }, [records, classFilter, statusFilter, search, classMap]);

  // Open Add modal with clean dual-parent form
  const openAdd = () => {
    setActionError(null);
    setForm({
      student_id: '',
      father_name: '',
      father_phone: '',
      father_occupation: '',
      mother_name: '',
      mother_phone: '',
      mother_occupation: '',
    });
    setAddOpen(true);
  };

  // Open Edit modal populated with existing father and mother details
  const openEdit = (record: StudentParentsRecord) => {
    setActionError(null);
    setEditRecord(record);

    if (record.isStandalone && record.standaloneParent) {
      setForm({
        student_id: '',
        father_name: getDisplayName(record.standaloneParent, ''),
        father_phone: String(record.standaloneParent.phone ?? ''),
        father_occupation: String(record.standaloneParent.occupation ?? ''),
        mother_name: '',
        mother_phone: '',
        mother_occupation: '',
      });
    } else {
      setForm({
        student_id: record.studentId ?? '',
        father_name: record.father ? getDisplayName(record.father, '') : '',
        father_phone: record.father ? String(record.father.phone ?? '') : '',
        father_occupation: record.father ? String(record.father.occupation ?? '') : '',
        mother_name: record.mother ? getDisplayName(record.mother, '') : '',
        mother_phone: record.mother ? String(record.mother.phone ?? '') : '',
        mother_occupation: record.mother ? String(record.mother.occupation ?? '') : '',
      });
    }
  };

  const openView = (record: StudentParentsRecord) => {
    setViewRecord(record);
  };

  const openDelete = (record: StudentParentsRecord) => {
    setDeleteRecord(record);
    if (record.father && record.mother) {
      setDeleteOption('both');
    } else if (record.father) {
      setDeleteOption('father');
    } else if (record.mother) {
      setDeleteOption('mother');
    } else {
      setDeleteOption('both');
    }
  };

  // Save new Father and Mother separately in Supabase and link to the same student
  const handleAddSave = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!form.student_id) {
      setActionError('Please select a student to link parents to.');
      return;
    }

    const hasFather = Boolean(
      form.father_name.trim() || form.father_phone.trim() || form.father_occupation.trim(),
    );
    const hasMother = Boolean(
      form.mother_name.trim() || form.mother_phone.trim() || form.mother_occupation.trim(),
    );

    if (!hasFather && !hasMother) {
      setActionError('Please enter at least one field for either Father or Mother.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();

      // 1. Create separate Father record if any father field is provided
      if (hasFather) {
        const fatherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.father_name.trim() || 'Father',
            name: form.father_name.trim() || 'Father',
            phone: form.father_phone.trim() || null,
            occupation: form.father_occupation.trim() || null,
            relationship: 'Father',
            relation: 'Father',
            is_active: true,
            active: true,
            status: 'active',
          },
          schema,
        );

        const { data: newFather, error: fErr } = await client
          .from('parents')
          .insert(fatherPayload)
          .select()
          .single();
        if (fErr) throw fErr;

        if (newFather?.id) {
          const fLinkPayload = filterPayloadBySchema(
            'student_guardians',
            {
              student_id: form.student_id,
              parent_id: newFather.id,
              relationship: 'Father',
              relation: 'Father',
              is_primary: true,
            },
            schema,
          );
          const { error: fLinkErr } = await client.from('student_guardians').insert(fLinkPayload);
          if (fLinkErr) throw fLinkErr;
        }
      }

      // 2. Create separate Mother record if any mother field is provided
      if (hasMother) {
        const motherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.mother_name.trim() || 'Mother',
            name: form.mother_name.trim() || 'Mother',
            phone: form.mother_phone.trim() || null,
            occupation: form.mother_occupation.trim() || null,
            relationship: 'Mother',
            relation: 'Mother',
            is_active: true,
            active: true,
            status: 'active',
          },
          schema,
        );

        const { data: newMother, error: mErr } = await client
          .from('parents')
          .insert(motherPayload)
          .select()
          .single();
        if (mErr) throw mErr;

        if (newMother?.id) {
          const mLinkPayload = filterPayloadBySchema(
            'student_guardians',
            {
              student_id: form.student_id,
              parent_id: newMother.id,
              relationship: 'Mother',
              relation: 'Mother',
              is_primary: false,
            },
            schema,
          );
          const { error: mLinkErr } = await client.from('student_guardians').insert(mLinkPayload);
          if (mLinkErr) throw mLinkErr;
        }
      }

      setActionNotice('Parent records created and linked to student successfully.');
      setAddOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'create parent records'));
    } finally {
      setSaving(false);
    }
  };

  // Update existing Father and Mother records separately without mixing details
  const handleEditSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!editRecord) return;
    setActionError(null);
    setSaving(true);
    try {
      const client = requireSupabase();
      const targetStudentId = editRecord.studentId || form.student_id;

      // --- 1. Handle Father details separately ---
      const hasFatherInput = Boolean(
        form.father_name.trim() || form.father_phone.trim() || form.father_occupation.trim(),
      );

      if (editRecord.father) {
        // Update existing Father row in Supabase
        const fatherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.father_name.trim() || getDisplayName(editRecord.father),
            name: form.father_name.trim() || getDisplayName(editRecord.father),
            phone: form.father_phone.trim() || null,
            occupation: form.father_occupation.trim() || null,
            relationship: 'Father',
            relation: 'Father',
          },
          schema,
        );
        const { error: fErr } = await client
          .from('parents')
          .update(fatherPayload)
          .eq('id', editRecord.father.id);
        if (fErr) throw fErr;
      } else if (hasFatherInput && targetStudentId) {
        // Create new Father row and link to student
        const fatherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.father_name.trim() || 'Father',
            name: form.father_name.trim() || 'Father',
            phone: form.father_phone.trim() || null,
            occupation: form.father_occupation.trim() || null,
            relationship: 'Father',
            relation: 'Father',
            is_active: true,
          },
          schema,
        );
        const { data: newFather, error: fErr } = await client
          .from('parents')
          .insert(fatherPayload)
          .select()
          .single();
        if (fErr) throw fErr;

        if (newFather?.id) {
          const fLinkPayload = filterPayloadBySchema(
            'student_guardians',
            {
              student_id: targetStudentId,
              parent_id: newFather.id,
              relationship: 'Father',
              relation: 'Father',
              is_primary: true,
            },
            schema,
          );
          const { error: fLinkErr } = await client.from('student_guardians').insert(fLinkPayload);
          if (fLinkErr) throw fLinkErr;
        }
      }

      // --- 2. Handle Mother details separately ---
      const hasMotherInput = Boolean(
        form.mother_name.trim() || form.mother_phone.trim() || form.mother_occupation.trim(),
      );

      if (editRecord.mother) {
        // Update existing Mother row in Supabase
        const motherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.mother_name.trim() || getDisplayName(editRecord.mother),
            name: form.mother_name.trim() || getDisplayName(editRecord.mother),
            phone: form.mother_phone.trim() || null,
            occupation: form.mother_occupation.trim() || null,
            relationship: 'Mother',
            relation: 'Mother',
          },
          schema,
        );
        const { error: mErr } = await client
          .from('parents')
          .update(motherPayload)
          .eq('id', editRecord.mother.id);
        if (mErr) throw mErr;
      } else if (hasMotherInput && targetStudentId) {
        // Create new Mother row and link to student
        const motherPayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.mother_name.trim() || 'Mother',
            name: form.mother_name.trim() || 'Mother',
            phone: form.mother_phone.trim() || null,
            occupation: form.mother_occupation.trim() || null,
            relationship: 'Mother',
            relation: 'Mother',
            is_active: true,
          },
          schema,
        );
        const { data: newMother, error: mErr } = await client
          .from('parents')
          .insert(motherPayload)
          .select()
          .single();
        if (mErr) throw mErr;

        if (newMother?.id) {
          const mLinkPayload = filterPayloadBySchema(
            'student_guardians',
            {
              student_id: targetStudentId,
              parent_id: newMother.id,
              relationship: 'Mother',
              relation: 'Mother',
              is_primary: false,
            },
            schema,
          );
          const { error: mLinkErr } = await client.from('student_guardians').insert(mLinkPayload);
          if (mLinkErr) throw mLinkErr;
        }
      }

      // Standalone parent update if applicable
      if (editRecord.isStandalone && editRecord.standaloneParent) {
        const standalonePayload = filterPayloadBySchema(
          'parents',
          {
            full_name: form.father_name.trim() || getDisplayName(editRecord.standaloneParent),
            name: form.father_name.trim() || getDisplayName(editRecord.standaloneParent),
            phone: form.father_phone.trim() || null,
            occupation: form.father_occupation.trim() || null,
          },
          schema,
        );
        const { error: stErr } = await client
          .from('parents')
          .update(standalonePayload)
          .eq('id', editRecord.standaloneParent.id);
        if (stErr) throw stErr;
      }

      setActionNotice('Parent records updated successfully.');
      setEditRecord(null);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'update parent records'));
    } finally {
      setSaving(false);
    }
  };

  // Permanently delete father, mother, or both parents with confirmation
  const handleDeleteConfirm = async () => {
    if (!deleteRecord) return;
    setDeleting(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const parentIdsToDelete: string[] = [];

      if (deleteRecord.isStandalone && deleteRecord.standaloneParent) {
        parentIdsToDelete.push(String(deleteRecord.standaloneParent.id));
      } else {
        if ((deleteOption === 'both' || deleteOption === 'father') && deleteRecord.father) {
          parentIdsToDelete.push(String(deleteRecord.father.id));
        }
        if ((deleteOption === 'both' || deleteOption === 'mother') && deleteRecord.mother) {
          parentIdsToDelete.push(String(deleteRecord.mother.id));
        }
        if (deleteOption === 'both' && !deleteRecord.father && !deleteRecord.mother) {
          for (const og of deleteRecord.otherGuardians) {
            if (og.parent?.id) {
              parentIdsToDelete.push(String(og.parent.id));
            }
          }
        }
      }

      for (const pid of parentIdsToDelete) {
        // Remove foreign key links from student_guardians first
        const { error: sgDelErr } = await client
          .from('student_guardians')
          .delete()
          .eq('parent_id', pid);
        if (sgDelErr) throw sgDelErr;
        try {
          await client.from('parent_message_pin_reset_requests').delete().eq('parent_id', pid);
        } catch {
          // Ignore if table or policy does not apply
        }
        try {
          await client.from('parent_message_pins').delete().eq('parent_id', pid);
        } catch {
          // Ignore if table or policy does not apply
        }

        // Permanently delete parent row
        const { error: delErr } = await client.from('parents').delete().eq('id', pid);
        if (delErr) throw delErr;
      }

      setActionNotice('Selected parent record(s) deleted successfully.');
      setDeleteRecord(null);
      if (viewRecord?.id === deleteRecord.id) {
        setViewRecord(null);
      }
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'delete parent records'));
    } finally {
      setDeleting(false);
    }
  };

  const handleLinkStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedParentForLinks || !linkStudentId) return;
    setLinking(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'student_guardians',
        {
          parent_id: selectedParentForLinks.id,
          student_id: linkStudentId,
          relationship: linkRelation.trim() || 'Parent',
          relation: linkRelation.trim() || 'Parent',
        },
        schema,
      );
      const { error: err } = await client.from('student_guardians').insert(payload);
      if (err) throw err;
      setLinkStudentId('');
      setSelectedParentForLinks(null);
      setActionNotice('Student linked to parent account.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'link student to parent'));
    } finally {
      setLinking(false);
    }
  };

  // Table columns displaying Student, Father, Mother, and Actions
  const columns: ColumnDef<StudentParentsRecord>[] = [
    {
      key: 'student',
      header: 'Student Information',
      sortable: true,
      sortValue: (r) => (r.student ? getDisplayName(r.student) : 'Standalone'),
      render: (r) => {
        if (r.student) {
          const cls = classMap.get(String(r.student.class_id));
          return (
            <div>
              <p className="font-semibold text-erp-ink">{getDisplayName(r.student)}</p>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-erp-muted">
                <span className="font-medium text-erp-ink-2">{getClassLabel(cls)}</span>
                {r.student.admission_number && (
                  <span>· Adm: {r.student.admission_number}</span>
                )}
                {r.student.sr_number && <span>· SR: {r.student.sr_number}</span>}
              </div>
            </div>
          );
        }
        return (
          <div>
            <span className="inline-flex items-center rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              Standalone Parent
            </span>
            <p className="mt-0.5 text-xs text-erp-muted">Unlinked parent record</p>
          </div>
        );
      },
    },
    {
      key: 'father',
      header: "Father's Details",
      render: (r) => {
        if (r.isStandalone) {
          const p = r.standaloneParent!;
          return (
            <div className="text-xs text-erp-ink-2">
              <p className="font-medium text-erp-ink">{getDisplayName(p)}</p>
              {p.phone && <p className="font-mono text-erp-muted tabular-nums">{p.phone}</p>}
              {p.occupation && <p className="text-erp-muted">{p.occupation}</p>}
            </div>
          );
        }
        if (!r.father) {
          if (r.otherGuardians.length > 0) {
            const first = r.otherGuardians[0];
            const gp = first.parent;
            return (
              <div className="text-xs text-erp-ink-2">
                <p className="font-medium text-erp-ink">
                  {gp ? getDisplayName(gp) : `Parent #${first.guardian.parent_id}`}
                </p>
                <p className="text-[11px] text-erp-muted">
                  {first.guardian.relationship ?? first.guardian.relation ?? 'Guardian'}
                </p>
                {gp?.phone && <p className="font-mono text-erp-ink-2 tabular-nums">{gp.phone}</p>}
              </div>
            );
          }
          return <span className="text-xs italic text-erp-muted">Not registered</span>;
        }
        return (
          <div className="text-xs text-erp-ink-2">
            <p className="font-medium text-erp-ink">{getDisplayName(r.father)}</p>
            {r.father.phone ? (
              <p className="font-mono text-erp-ink-2 tabular-nums">{r.father.phone}</p>
            ) : (
              <p className="text-erp-muted">No phone</p>
            )}
            {r.father.occupation && (
              <span className="mt-0.5 inline-block rounded bg-erp-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-erp-ink-2">
                {r.father.occupation}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'mother',
      header: "Mother's Details",
      render: (r) => {
        if (r.isStandalone) {
          return <span className="text-xs italic text-erp-muted">—</span>;
        }
        if (!r.mother) {
          return <span className="text-xs italic text-erp-muted">Not registered</span>;
        }
        return (
          <div className="text-xs text-erp-ink-2">
            <p className="font-medium text-erp-ink">{getDisplayName(r.mother)}</p>
            {r.mother.phone ? (
              <p className="font-mono text-erp-ink-2 tabular-nums">{r.mother.phone}</p>
            ) : (
              <p className="text-erp-muted">No phone</p>
            )}
            {r.mother.occupation && (
              <span className="mt-0.5 inline-block rounded bg-erp-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-erp-ink-2">
                {r.mother.occupation}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const hasBoth = Boolean(r.father && r.mother);
        const hasOne = Boolean(r.father || r.mother || r.standaloneParent);
        if (hasBoth) {
          return <StatusText label="Both Registered" tone="success" />;
        }
        if (hasOne) {
          return <StatusText label="Partial" tone="warning" />;
        }
        if (r.otherGuardians.length > 0) {
          return <StatusText label="Guardian Linked" tone="info" />;
        }
        return <StatusText label="None" tone="neutral" />;
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          {r.isStandalone && r.standaloneParent && (
            <button
              type="button"
              onClick={() => {
                setLinkStudentId('');
                setLinkRelation('Father');
                setSelectedParentForLinks(r.standaloneParent!);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-accent-text"
              title="Link standalone parent to student"
            >
              <Link2 className="h-3.5 w-3.5 text-erp-muted" />
              <span className="hidden sm:inline">Link</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openView(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="View parent profile"
          >
            <Eye className="h-3.5 w-3.5 text-erp-muted" />
            <span className="hidden sm:inline">View</span>
          </button>
          <button
            type="button"
            onClick={() => openEdit(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Edit parent details"
          >
            <Edit3 className="h-3.5 w-3.5 text-erp-muted" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => openDelete(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/70 bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:border-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
            title="Delete parent record"
          >
            <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            <span>Delete</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Parent Management"
        subtitle="Manage Father and Mother details separately in Supabase and link both to the student."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Parents</span>
          </button>
        }
      />

      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-erp-border bg-erp-surface p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            aria-label="Filter by class"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {getClassLabel(c)}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            aria-label="Filter by parent status"
          >
            <option value="all">All Records</option>
            <option value="both">Both Parents Added</option>
            <option value="father_only">Father Only</option>
            <option value="mother_only">Mother Only</option>
            <option value="unlinked">Standalone / Unlinked</option>
          </select>

          {(classFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setClassFilter('all');
                setStatusFilter('all');
              }}
              className="text-xs font-medium text-erp-accent-text hover:underline"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-erp-muted tabular-nums">
          <span className="rounded bg-erp-surface-2 px-2 py-0.5 font-medium text-erp-ink-2">
            {filteredRecords.length} {filteredRecords.length === 1 ? 'Record' : 'Records'}
          </span>
        </div>
      </div>

      <DataTable
        rows={filteredRecords}
        columns={columns}
        rowKey={(r, idx) => r.id ?? String(idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search student name, father name, mother name, phone, occupation..."
        searchValue={search}
        onSearchChange={setSearch}
        emptyTitle="No parent records found"
        emptyDescription="No student parent entries match your search or filter."
      />

      {/* Add Parents Modal (Separate Father and Mother sections) */}
      <Modal
        open={addOpen}
        title="Add Parent Details"
        subtitle="Father and Mother records will be saved separately in Supabase and linked to the selected student."
        maxWidthClass="max-w-3xl"
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAddSave} className="space-y-5">
          {/* Student selection (Required) */}
          <div className="rounded-xl border border-erp-border bg-erp-surface-2/70 p-4">
            <label className="block text-xs font-semibold uppercase tracking-wider text-erp-ink-2">
              Student Link * <span className="text-red-500 font-normal">(Required)</span>
            </label>
            <select
              required
              value={form.student_id}
              onChange={(e) => setForm({ ...form, student_id: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            >
              <option value="">Select student...</option>
              {students
                .filter((s) => getIsActive(s))
                .map((s) => {
                  const cls = classMap.get(String(s.class_id));
                  return (
                    <option key={String(s.id)} value={String(s.id)}>
                      {getDisplayName(s)} — {getClassLabel(cls)}{' '}
                      {s.admission_number ? `(Adm: ${s.admission_number})` : ''}
                    </option>
                  );
                })}
            </select>
            <p className="mt-1.5 text-xs text-erp-muted">
              All other fields below are optional. Fill in Father, Mother, or both.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Father's Details Card */}
            <div className="rounded-xl border border-sky-100 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/25 p-4 space-y-3.5">
              <div className="flex items-center gap-2 border-b border-sky-100 dark:border-sky-900/60 pb-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300">
                  <User className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-erp-ink">Father&apos;s Details</h3>
                  <span className="text-[11px] text-erp-muted">Saved as separate record</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Father&apos;s Name</label>
                <input
                  type="text"
                  value={form.father_name}
                  onChange={(e) => setForm({ ...form, father_name: e.target.value })}
                  placeholder="e.g. Ramesh Sharma"
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">
                  Father&apos;s Phone Number <span className="font-normal text-erp-muted">(Optional)</span>
                </label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                    <Phone className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="tel"
                    value={form.father_phone}
                    onChange={(e) => setForm({ ...form, father_phone: e.target.value })}
                    placeholder="+91... (Optional)"
                    className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">
                  Father&apos;s Occupation <span className="font-normal text-erp-muted">(Optional)</span>
                </label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                    <Briefcase className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="text"
                    value={form.father_occupation}
                    onChange={(e) => setForm({ ...form, father_occupation: e.target.value })}
                    placeholder="e.g. Civil Engineer / Business (Optional)"
                    className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Mother's Details Card */}
            <div className="rounded-xl border border-rose-100 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/25 p-4 space-y-3.5">
              <div className="flex items-center gap-2 border-b border-rose-100 dark:border-rose-900/60 pb-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300">
                  <User className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-erp-ink">Mother&apos;s Details</h3>
                  <span className="text-[11px] text-erp-muted">Saved as separate record</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Mother&apos;s Name</label>
                <input
                  type="text"
                  value={form.mother_name}
                  onChange={(e) => setForm({ ...form, mother_name: e.target.value })}
                  placeholder="e.g. Sunita Sharma"
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">
                  Mother&apos;s Phone Number <span className="font-normal text-erp-muted">(Optional)</span>
                </label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                    <Phone className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="tel"
                    value={form.mother_phone}
                    onChange={(e) => setForm({ ...form, mother_phone: e.target.value })}
                    placeholder="+91... (Optional)"
                    className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-erp-ink-2">
                  Mother&apos;s Occupation <span className="font-normal text-erp-muted">(Optional)</span>
                </label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                    <Briefcase className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="text"
                    value={form.mother_occupation}
                    onChange={(e) => setForm({ ...form, mother_occupation: e.target.value })}
                    placeholder="e.g. Doctor / Teacher / Homemaker (Optional)"
                    className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-erp-border pt-4">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-5 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Parents'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Parents Modal */}
      <Modal
        open={Boolean(editRecord)}
        title={
          editRecord
            ? `Edit Parent Details — ${getDisplayName(editRecord.student ?? editRecord.standaloneParent)}`
            : 'Edit Parent Details'
        }
        subtitle="Father and Mother records update their respective separate Supabase entries."
        maxWidthClass="max-w-3xl"
        onClose={() => setEditRecord(null)}
      >
        {editRecord && (
          <form onSubmit={handleEditSave} className="space-y-5">
            {editRecord.student && (
              <div className="rounded-xl border border-erp-border bg-erp-surface-2/70 p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-xs uppercase font-medium text-erp-muted">Linked Student</span>
                  <p className="font-semibold text-erp-ink">{getDisplayName(editRecord.student)}</p>
                </div>
                <div className="text-right text-xs text-erp-muted">
                  <p>{getClassLabel(classMap.get(String(editRecord.student.class_id)))}</p>
                  {editRecord.student.admission_number && (
                    <p>Adm: {editRecord.student.admission_number}</p>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Father's Details */}
              <div className="rounded-xl border border-sky-100 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/25 p-4 space-y-3.5">
                <div className="flex items-center gap-2 border-b border-sky-100 dark:border-sky-900/60 pb-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300">
                    <User className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-erp-ink">Father&apos;s Details</h3>
                    <span className="text-[11px] text-erp-muted">
                      {editRecord.father ? 'Existing record' : 'Not registered yet'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">Father&apos;s Name</label>
                  <input
                    type="text"
                    value={form.father_name}
                    onChange={(e) => setForm({ ...form, father_name: e.target.value })}
                    placeholder="Father full name"
                    className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">
                    Father&apos;s Phone Number <span className="font-normal text-erp-muted">(Optional)</span>
                  </label>
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                      <Phone className="h-3.5 w-3.5" />
                    </span>
                    <input
                      type="tel"
                      value={form.father_phone}
                      onChange={(e) => setForm({ ...form, father_phone: e.target.value })}
                      placeholder="Father phone number (Optional)"
                      className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">
                    Father&apos;s Occupation <span className="font-normal text-erp-muted">(Optional)</span>
                  </label>
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                      <Briefcase className="h-3.5 w-3.5" />
                    </span>
                    <input
                      type="text"
                      value={form.father_occupation}
                      onChange={(e) => setForm({ ...form, father_occupation: e.target.value })}
                      placeholder="Father occupation (Optional)"
                      className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Mother's Details */}
              <div className="rounded-xl border border-rose-100 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/25 p-4 space-y-3.5">
                <div className="flex items-center gap-2 border-b border-rose-100 dark:border-rose-900/60 pb-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300">
                    <User className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-erp-ink">Mother&apos;s Details</h3>
                    <span className="text-[11px] text-erp-muted">
                      {editRecord.mother ? 'Existing record' : 'Not registered yet'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">Mother&apos;s Name</label>
                  <input
                    type="text"
                    value={form.mother_name}
                    onChange={(e) => setForm({ ...form, mother_name: e.target.value })}
                    placeholder="Mother full name"
                    className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">
                    Mother&apos;s Phone Number <span className="font-normal text-erp-muted">(Optional)</span>
                  </label>
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                      <Phone className="h-3.5 w-3.5" />
                    </span>
                    <input
                      type="tel"
                      value={form.mother_phone}
                      onChange={(e) => setForm({ ...form, mother_phone: e.target.value })}
                      placeholder="Mother phone number (Optional)"
                      className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-erp-ink-2">
                    Mother&apos;s Occupation <span className="font-normal text-erp-muted">(Optional)</span>
                  </label>
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                      <Briefcase className="h-3.5 w-3.5" />
                    </span>
                    <input
                      type="text"
                      value={form.mother_occupation}
                      onChange={(e) => setForm({ ...form, mother_occupation: e.target.value })}
                      placeholder="Mother occupation (Optional)"
                      className="w-full rounded-lg border border-erp-border bg-erp-surface pl-8 pr-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-erp-border pt-4">
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-erp-accent px-5 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* View Parents Profile Modal */}
      <Modal
        open={Boolean(viewRecord)}
        title={
          viewRecord?.student
            ? `${getDisplayName(viewRecord.student)} — Parent Profile`
            : 'Parent Details'
        }
        subtitle="Complete record of father, mother, and guardian contacts."
        maxWidthClass="max-w-3xl"
        onClose={() => setViewRecord(null)}
      >
        {viewRecord && (
          <div className="space-y-5">
            {viewRecord.student && (
              <div className="rounded-xl border border-erp-border bg-erp-surface-2/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold uppercase text-erp-muted">Student</span>
                    <h3 className="text-base font-semibold text-erp-ink">
                      {getDisplayName(viewRecord.student)}
                    </h3>
                  </div>
                  <div className="text-right text-xs text-erp-ink-2">
                    <p className="font-medium text-erp-ink">
                      {getClassLabel(classMap.get(String(viewRecord.student.class_id)))}
                    </p>
                    {viewRecord.student.admission_number && (
                      <p>Adm No: {viewRecord.student.admission_number}</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Father Card */}
              <div className="rounded-xl border border-sky-100 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/25 p-4">
                <div className="flex items-center gap-2 border-b border-sky-100 dark:border-sky-900/60 pb-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300">
                    <User className="h-4 w-4" />
                  </span>
                  <div>
                    <h4 className="text-sm font-semibold text-erp-ink">Father</h4>
                    <span className="text-[11px] text-erp-muted">
                      {viewRecord.father ? 'Registered' : 'Not added yet'}
                    </span>
                  </div>
                </div>
                {viewRecord.father ? (
                  <div className="mt-3 space-y-2 text-xs">
                    <div>
                      <span className="text-erp-muted">Name</span>
                      <p className="text-sm font-medium text-erp-ink">
                        {getDisplayName(viewRecord.father)}
                      </p>
                    </div>
                    <div>
                      <span className="text-erp-muted">Phone</span>
                      <p className="font-mono text-erp-ink">
                        {viewRecord.father.phone ? (
                          <a
                            href={`tel:${viewRecord.father.phone}`}
                            className="text-erp-accent-text hover:underline"
                          >
                            {viewRecord.father.phone}
                          </a>
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>
                    <div>
                      <span className="text-erp-muted">Occupation</span>
                      <p className="text-erp-ink-2">{viewRecord.father.occupation ?? '—'}</p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-xs italic text-erp-muted">No father details registered.</p>
                )}
              </div>

              {/* Mother Card */}
              <div className="rounded-xl border border-rose-100 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/25 p-4">
                <div className="flex items-center gap-2 border-b border-rose-100 dark:border-rose-900/60 pb-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300">
                    <User className="h-4 w-4" />
                  </span>
                  <div>
                    <h4 className="text-sm font-semibold text-erp-ink">Mother</h4>
                    <span className="text-[11px] text-erp-muted">
                      {viewRecord.mother ? 'Registered' : 'Not added yet'}
                    </span>
                  </div>
                </div>
                {viewRecord.mother ? (
                  <div className="mt-3 space-y-2 text-xs">
                    <div>
                      <span className="text-erp-muted">Name</span>
                      <p className="text-sm font-medium text-erp-ink">
                        {getDisplayName(viewRecord.mother)}
                      </p>
                    </div>
                    <div>
                      <span className="text-erp-muted">Phone</span>
                      <p className="font-mono text-erp-ink">
                        {viewRecord.mother.phone ? (
                          <a
                            href={`tel:${viewRecord.mother.phone}`}
                            className="text-erp-accent-text hover:underline"
                          >
                            {viewRecord.mother.phone}
                          </a>
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>
                    <div>
                      <span className="text-erp-muted">Occupation</span>
                      <p className="text-erp-ink-2">{viewRecord.mother.occupation ?? '—'}</p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-xs italic text-erp-muted">No mother details registered.</p>
                )}
              </div>
            </div>

            {/* Other Guardians */}
            {viewRecord.otherGuardians.length > 0 && (
              <div className="rounded-xl border border-erp-border p-4">
                <h4 className="text-xs font-semibold uppercase text-erp-muted">Other Guardians</h4>
                <ul className="mt-2 divide-y divide-erp-border-subtle">
                  {viewRecord.otherGuardians.map(({ guardian: g, parent: p }) => (
                    <li key={String(g.id)} className="py-2 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-erp-ink">
                          {p ? getDisplayName(p) : `Parent #${g.parent_id}`}
                        </p>
                        <p className="text-erp-muted">{g.relationship ?? g.relation ?? 'Guardian'}</p>
                      </div>
                      {p?.phone && <span className="font-mono text-erp-ink-2">{p.phone}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-erp-border pt-4">
              <button
                type="button"
                onClick={() => setViewRecord(null)}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewRecord;
                  setViewRecord(null);
                  openEdit(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
              >
                <Edit3 className="h-4 w-4" />
                <span>Edit Parents</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Parent Confirmation Modal */}
      {deleteRecord && (
        <Modal
          open={Boolean(deleteRecord)}
          title="Delete Parent Records"
          subtitle={
            deleteRecord.student
              ? `Remove parent records for ${getDisplayName(deleteRecord.student)}`
              : 'Remove standalone parent account'
          }
          onClose={() => setDeleteRecord(null)}
        >
          <div className="space-y-4">
            <p className="text-sm text-erp-ink-2">
              This will permanently delete the selected parent record(s) from Supabase.
            </p>

            {deleteRecord.father && deleteRecord.mother ? (
              <div className="rounded-xl border border-erp-border bg-erp-surface-2 p-4 space-y-3">
                <label className="block text-xs font-semibold uppercase text-erp-ink-2">
                  Choose which record(s) to permanently delete:
                </label>
                <div className="space-y-2 text-sm text-erp-ink">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="deleteOption"
                      checked={deleteOption === 'both'}
                      onChange={() => setDeleteOption('both')}
                      className="text-erp-accent-text"
                    />
                    <span>
                      <strong>Both Parents</strong> ({getDisplayName(deleteRecord.father)} &amp;{' '}
                      {getDisplayName(deleteRecord.mother)})
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="deleteOption"
                      checked={deleteOption === 'father'}
                      onChange={() => setDeleteOption('father')}
                      className="text-erp-accent-text"
                    />
                    <span>
                      <strong>Father only</strong> ({getDisplayName(deleteRecord.father)})
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="deleteOption"
                      checked={deleteOption === 'mother'}
                      onChange={() => setDeleteOption('mother')}
                      className="text-erp-accent-text"
                    />
                    <span>
                      <strong>Mother only</strong> ({getDisplayName(deleteRecord.mother)})
                    </span>
                  </label>
                </div>
              </div>
            ) : deleteRecord.father ? (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-3.5 text-xs text-amber-900 dark:text-amber-100">
                Are you sure you want to delete father&apos;s record for{' '}
                <strong>{getDisplayName(deleteRecord.father)}</strong>?
              </div>
            ) : deleteRecord.mother ? (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-3.5 text-xs text-amber-900 dark:text-amber-100">
                Are you sure you want to delete mother&apos;s record for{' '}
                <strong>{getDisplayName(deleteRecord.mother)}</strong>?
              </div>
            ) : deleteRecord.otherGuardians.length > 0 ? (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-3.5 text-xs text-amber-900 dark:text-amber-100">
                Are you sure you want to permanently delete the linked guardian record(s):{' '}
                <strong>
                  {deleteRecord.otherGuardians
                    .map((og) => (og.parent ? getDisplayName(og.parent) : `Parent #${og.guardian.parent_id}`))
                    .join(', ')}
                </strong>
                ?
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-3.5 text-xs text-amber-900 dark:text-amber-100">
                Are you sure you want to permanently delete parent record{' '}
                <strong>{getDisplayName(deleteRecord.standaloneParent)}</strong>?
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-erp-border pt-4">
              <button
                type="button"
                onClick={() => setDeleteRecord(null)}
                disabled={deleting}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{deleting ? 'Deleting...' : 'Permanently Delete'}</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Secondary Guardian Links Modal (for standalone parent links) */}
      <Modal
        open={Boolean(selectedParentForLinks)}
        title={
          selectedParentForLinks
            ? `${getDisplayName(selectedParentForLinks)} — Guardian Links`
            : 'Guardian Links'
        }
        subtitle="Manage student–guardian relationships in student_guardians."
        onClose={() => setSelectedParentForLinks(null)}
      >
        {selectedParentForLinks && (
          <div className="space-y-5">
            <form onSubmit={handleLinkStudent} className="flex flex-col gap-2.5 sm:flex-row">
              <select
                value={linkStudentId}
                onChange={(e) => setLinkStudentId(e.target.value)}
                className="flex-1 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select student to link...</option>
                {students
                  .filter((s) => getIsActive(s))
                  .map((s) => (
                    <option key={String(s.id)} value={String(s.id)}>
                      {getDisplayName(s)} {s.admission_number ? `(${s.admission_number})` : ''}
                    </option>
                  ))}
              </select>
              <input
                type="text"
                value={linkRelation}
                onChange={(e) => setLinkRelation(e.target.value)}
                placeholder="Relationship"
                className="w-full rounded-lg border border-erp-border px-3 py-2 text-sm sm:w-36 focus:border-erp-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={!linkStudentId || linking}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Link2 className="h-4 w-4" />
                <span>{linking ? 'Linking...' : 'Link Student'}</span>
              </button>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
