import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  KeyRound,
  Link2,
  ListOrdered,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { StudentAvatar } from '../components/ui/StudentAvatar';
import { useAuth } from '../context/AuthContext';
import { downloadCsv, parseCsvText } from '../lib/csv';
import {
  filterPayloadBySchema,
  formatDate,
  getClassLabel,
  getDisplayName,
  getIsActive,
} from '../lib/erpHelpers';
import {
  provisionStudentAccounts,
  type ProvisionAccountSuccessItem,
} from '../lib/studentAccountUtils';
import {
  STUDENT_PHOTO_SQL_MIGRATION,
  deleteStudentPhoto,
  getStudentPhotoPath,
  resolveStudentPhotoSignedUrls,
  uploadOrReplaceStudentPhoto,
  validateStudentPhotoFile,
  type StudentPhotoStorageError,
} from '../lib/studentPhotoUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { AppRoute, ErpRow } from '../types/erp';

interface StudentsViewProps {
  initialSearch?: string;
  onNavigate?: (route: AppRoute) => void;
}

export function StudentsView({ initialSearch = '', onNavigate }: StudentsViewProps) {
  const { schema, profile, isAuthorizedAdmin } = useAuth();
  const isAdmin =
    isAuthorizedAdmin && String(profile?.role ?? '').toLowerCase().trim() === 'admin';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const addPhotoInputRef = useRef<HTMLInputElement>(null);

  const [students, setStudents] = useState<ErpRow[]>([]);
  const [photoUrlByStudentId, setPhotoUrlByStudentId] = useState<Record<string, string>>({});
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [parents, setParents] = useState<ErpRow[]>([]);
  const [guardians, setGuardians] = useState<ErpRow[]>([]);
  const [buses, setBuses] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [search, setSearch] = useState(initialSearch);
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');

  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<ErpRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [customHouseMode, setCustomHouseMode] = useState(false);
  const [customBusMode, setCustomBusMode] = useState(false);

  const [profileStudent, setProfileStudent] = useState<ErpRow | null>(null);
  const [guardianParentId, setGuardianParentId] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('Mother');
  const [linkingGuardian, setLinkingGuardian] = useState(false);

  const [photoTargetStudent, setPhotoTargetStudent] = useState<ErpRow | null>(null);
  const [uploadingPhotoId, setUploadingPhotoId] = useState<string | null>(null);
  const [previewPhotoStudent, setPreviewPhotoStudent] = useState<ErpRow | null>(null);
  const [deletePhotoTarget, setDeletePhotoTarget] = useState<ErpRow | null>(null);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  const [pendingAddPhotoFile, setPendingAddPhotoFile] = useState<File | null>(null);
  const [pendingAddPhotoPreviewUrl, setPendingAddPhotoPreviewUrl] = useState<string | null>(null);
  const [photoMigrationNeeded, setPhotoMigrationNeeded] = useState(false);
  const [photoSqlModalOpen, setPhotoSqlModalOpen] = useState(false);
  const [photoSqlCopied, setPhotoSqlCopied] = useState(false);

  const [statusTarget, setStatusTarget] = useState<{
    student: ErpRow;
    mode: 'delete' | 'reactivate';
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // One-time in-memory display of auto-generated credentials when adding new student(s)
  const [provisionedCredentials, setProvisionedCredentials] = useState<
    ProvisionAccountSuccessItem[]
  >([]);
  const [copiedCredentialId, setCopiedCredentialId] = useState<string | null>(null);

  const [form, setForm] = useState({
    full_name: '',
    admission_number: '',
    sr_number: '',
    roll_number: '',
    class_id: '',
    class_name: '',
    section: '',
    house: '',
    mode_of_transport: 'Self',
    bus_no: '',
    gender: '',
    date_of_birth: '',
    blood_group: '',
    email: '',
    phone: '',
    address: '',
    is_active: true,
  });

  const normalizeTransportMode = (value: unknown): '' | 'Self' | 'Bus' => {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'bus') return 'Bus';
    if (raw === 'self') return 'Self';
    return '';
  };

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [sRes, cRes, pRes, gRes, bRes, aRes] = await Promise.all([
        client.from('students').select('*'),
        client.from('classes').select('*'),
        client.from('parents').select('*'),
        client.from('student_guardians').select('*'),
        client.from('buses').select('*'),
        client.from('student_bus_assignments').select('*'),
      ]);

      if (sRes.error) throw sRes.error;
      const loadedStudents = sRes.data ?? [];
      setStudents(loadedStudents);
      setClasses(cRes.data ?? []);
      setParents(pRes.data ?? []);
      setGuardians(gRes.data ?? []);
      setBuses(bRes.error ? [] : (bRes.data ?? []));
      setAssignments(aRes.error ? [] : (aRes.data ?? []));

      const resolvedUrls = await resolveStudentPhotoSignedUrls(loadedStudents);
      setPhotoUrlByStudentId(resolvedUrls);
    } catch (err) {
      setError(formatSupabaseError(err, 'load student records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      if (pendingAddPhotoPreviewUrl) {
        URL.revokeObjectURL(pendingAddPhotoPreviewUrl);
      }
    };
  }, [pendingAddPhotoPreviewUrl]);

  const classMap = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const c of classes) map.set(String(c.id), c);
    return map;
  }, [classes]);

  const parentMap = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const p of parents) map.set(String(p.id), p);
    return map;
  }, [parents]);

  const guardiansByStudent = useMemo(() => {
    const map = new Map<string, ErpRow[]>();
    for (const g of guardians) {
      const sid = String(g.student_id ?? '');
      if (!sid) continue;
      const list = map.get(sid) ?? [];
      list.push(g);
      map.set(sid, list);
    }
    return map;
  }, [guardians]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const s of students) {
      if (getIsActive(s)) active++;
      else inactive++;
    }
    return { active, inactive, all: students.length };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const active = getIsActive(s);
      if (statusFilter === 'active' && !active) return false;
      if (statusFilter === 'inactive' && active) return false;
      if (classFilter !== 'all' && String(s.class_id ?? '') !== classFilter) return false;
      if (!q) return true;
      const hay = [
        getDisplayName(s),
        s.admission_number,
        s.sr_number,
        s.roll_number,
        s.house,
        s.mode_of_transport,
        s.bus_no,
        s.email,
        s.phone,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [students, search, classFilter, statusFilter]);

  const houseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const def of ['Red', 'Blue', 'Green', 'Yellow']) {
      map.set(def.toLowerCase(), def);
    }
    for (const s of students) {
      const h = String(s.house ?? '').trim();
      if (h && !map.has(h.toLowerCase())) map.set(h.toLowerCase(), h);
    }
    const current = form.house.trim();
    if (current && !map.has(current.toLowerCase())) {
      map.set(current.toLowerCase(), current);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [students, form.house]);

  const busMap = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const b of buses) map.set(String(b.id), b);
    return map;
  }, [buses]);

  const assignmentByStudentId = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const a of assignments) {
      const sid = String(a.student_id ?? '');
      if (sid) map.set(sid, a);
    }
    return map;
  }, [assignments]);

  const activeBusNumberSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of buses) {
      if (getIsActive(b)) {
        const num = String(b.bus_number ?? b.number ?? b.bus_code ?? '').trim().toLowerCase();
        if (num) set.add(num);
      }
    }
    return set;
  }, [buses]);

  const busNumberOptions = useMemo(() => {
    const set = new Set<string>();
    for (const bus of buses) {
      if (getIsActive(bus)) {
        const num = String(bus.bus_number ?? bus.bus_no ?? bus.number ?? bus.name ?? '').trim();
        if (num) set.add(num);
      }
    }
    const current = form.bus_no.trim();
    if (current) set.add(current);
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [buses, form.bus_no]);

  const getRowClassName = (cls: ErpRow): string =>
    String(cls.class_name ?? cls.name ?? cls.grade ?? cls.standard ?? '').trim();

  const getRowSection = (cls: ErpRow): string =>
    String(cls.section ?? cls.section_name ?? '').trim();

  const distinctClassNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of classes) {
      const cname = getRowClassName(c);
      if (cname) set.add(cname);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [classes]);

  const availableSectionsForFormClass = useMemo(() => {
    if (!form.class_name) return [];
    const set = new Set<string>();
    for (const c of classes) {
      if (getRowClassName(c) === form.class_name) {
        const sec = getRowSection(c);
        if (sec) set.add(sec);
      }
    }
    return Array.from(set).sort();
  }, [classes, form.class_name]);

  const findMatchingClassRow = (className: string, section: string): ErpRow | null => {
    if (!className) return null;
    const exact = classes.find(
      (c) => getRowClassName(c) === className && getRowSection(c) === section,
    );
    if (exact) return exact;
    if (!section) {
      const noSection = classes.find(
        (c) => getRowClassName(c) === className && getRowSection(c) === '',
      );
      if (noSection) return noSection;
    }
    return null;
  };

  const handleClassNameChange = (nextClassName: string) => {
    if (!nextClassName) {
      setForm((prev) => ({ ...prev, class_name: '', section: '', class_id: '' }));
      return;
    }
    const matchingRows = classes.filter((c) => getRowClassName(c) === nextClassName);
    const sections = matchingRows.map(getRowSection).filter(Boolean);
    const nextSection = sections.length === 1 ? sections[0] : '';
    const matched = findMatchingClassRow(nextClassName, nextSection);
    setForm((prev) => ({
      ...prev,
      class_name: nextClassName,
      section: nextSection,
      class_id: matched ? String(matched.id) : '',
    }));
  };

  const handleSectionChange = (nextSection: string) => {
    const matched = findMatchingClassRow(form.class_name, nextSection);
    setForm((prev) => ({
      ...prev,
      section: nextSection,
      class_id: matched ? String(matched.id) : '',
    }));
  };

  const clearPendingAddPhoto = () => {
    if (pendingAddPhotoPreviewUrl) {
      URL.revokeObjectURL(pendingAddPhotoPreviewUrl);
    }
    setPendingAddPhotoFile(null);
    setPendingAddPhotoPreviewUrl(null);
  };

  const openAddModal = () => {
    setEditingStudent(null);
    setActionError(null);
    setPhotoMigrationNeeded(false);
    setCustomHouseMode(false);
    setCustomBusMode(false);
    clearPendingAddPhoto();
    setForm({
      full_name: '',
      admission_number: '',
      sr_number: '',
      roll_number: '',
      class_id: '',
      class_name: '',
      section: '',
      house: '',
      mode_of_transport: 'Self',
      bus_no: '',
      gender: '',
      date_of_birth: '',
      blood_group: '',
      email: '',
      phone: '',
      address: '',
      is_active: true,
    });
    setFormOpen(true);
  };

  const openEditModal = (student: ErpRow) => {
    setEditingStudent(student);
    setActionError(null);
    setPhotoMigrationNeeded(false);
    setCustomHouseMode(false);
    setCustomBusMode(false);
    clearPendingAddPhoto();
    const linkedClass = student.class_id ? classMap.get(String(student.class_id)) : null;
    const loadedMode = normalizeTransportMode(student.mode_of_transport);
    setForm({
      full_name: getDisplayName(student, ''),
      admission_number: String(student.admission_number ?? ''),
      sr_number: String(student.sr_number ?? ''),
      roll_number: String(student.roll_number ?? ''),
      class_id: String(student.class_id ?? ''),
      class_name: linkedClass ? getRowClassName(linkedClass) : '',
      section: linkedClass ? getRowSection(linkedClass) : '',
      house: String(student.house ?? '').trim(),
      mode_of_transport: loadedMode,
      bus_no: loadedMode === 'Self' ? '' : String(student.bus_no ?? '').trim(),
      gender: String(student.gender ?? ''),
      date_of_birth: String(student.date_of_birth ?? '').slice(0, 10),
      blood_group: String(student.blood_group ?? ''),
      email: String(student.email ?? ''),
      phone: String(student.phone ?? ''),
      address: String(student.address ?? ''),
      is_active: getIsActive(student),
    });
    setFormOpen(true);
  };

  const triggerPhotoPicker = (student: ErpRow) => {
    setActionError(null);
    setPhotoMigrationNeeded(false);
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may manage student profile photos.');
      return;
    }
    setPhotoTargetStudent(student);
    photoInputRef.current?.click();
  };

  const handlePendingAddPhotoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActionError(null);
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may upload student profile photos.');
      return;
    }
    try {
      await validateStudentPhotoFile(file);
      if (pendingAddPhotoPreviewUrl) {
        URL.revokeObjectURL(pendingAddPhotoPreviewUrl);
      }
      setPendingAddPhotoFile(file);
      setPendingAddPhotoPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Invalid photo selected.');
    }
  };

  const syncStudentPhotoLocally = (
    studentId: string,
    photoPath: string | null,
    signedUrl: string | null,
  ) => {
    setStudents((prev) =>
      prev.map((row) =>
        String(row.id) === studentId ? { ...row, photo_path: photoPath } : row,
      ),
    );
    setEditingStudent((prev) =>
      prev && String(prev.id) === studentId ? { ...prev, photo_path: photoPath } : prev,
    );
    setProfileStudent((prev) =>
      prev && String(prev.id) === studentId ? { ...prev, photo_path: photoPath } : prev,
    );
    setPreviewPhotoStudent((prev) =>
      prev && String(prev.id) === studentId ? { ...prev, photo_path: photoPath } : prev,
    );
    setPhotoUrlByStudentId((prev) => {
      const next = { ...prev };
      if (signedUrl) {
        next[studentId] = signedUrl;
      } else {
        delete next[studentId];
      }
      return next;
    });
  };

  const handlePhotoFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = photoTargetStudent;
    setPhotoTargetStudent(null);
    if (!file || !target) return;

    const targetId = String(target.id);
    const targetName = getDisplayName(target);
    const hadExisting = Boolean(getStudentPhotoPath(target));

    setActionError(null);
    setActionNotice(null);
    setPhotoMigrationNeeded(false);
    setUploadingPhotoId(targetId);

    try {
      const result = await uploadOrReplaceStudentPhoto({
        studentId: target.id,
        file,
        existingPhotoPath: getStudentPhotoPath(target),
        isAdmin,
      });

      syncStudentPhotoLocally(targetId, result.photoPath, result.signedUrl);
      setActionNotice(
        hadExisting
          ? `Replaced profile photo for ${targetName}.`
          : `Uploaded and linked profile photo for ${targetName}.`,
      );
      await loadData();
    } catch (err) {
      const photoErr = err as StudentPhotoStorageError;
      if (photoErr.needsMigration) {
        setPhotoMigrationNeeded(true);
      }
      setActionError(photoErr.message || 'Unable to upload student profile photo.');
    } finally {
      setUploadingPhotoId(null);
    }
  };

  const requestDeletePhoto = (student: ErpRow) => {
    setActionError(null);
    setPhotoMigrationNeeded(false);
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may delete student profile photos.');
      return;
    }
    if (!getStudentPhotoPath(student)) return;
    setDeletePhotoTarget(student);
  };

  const handleConfirmDeletePhoto = async () => {
    if (!deletePhotoTarget) return;
    const targetId = String(deletePhotoTarget.id);
    const targetName = getDisplayName(deletePhotoTarget);
    const existingPath = getStudentPhotoPath(deletePhotoTarget);

    setDeletingPhoto(true);
    setActionError(null);
    setActionNotice(null);
    setPhotoMigrationNeeded(false);

    try {
      await deleteStudentPhoto({
        studentId: deletePhotoTarget.id,
        existingPhotoPath: existingPath,
        isAdmin,
      });
      syncStudentPhotoLocally(targetId, null, null);
      setDeletePhotoTarget(null);
      setActionNotice(`Deleted profile photo for ${targetName}. Default avatar restored.`);
      await loadData();
    } catch (err) {
      const photoErr = err as StudentPhotoStorageError;
      if (photoErr.needsMigration) {
        setPhotoMigrationNeeded(true);
      }
      setActionError(photoErr.message || 'Unable to delete student profile photo.');
      setDeletePhotoTarget(null);
    } finally {
      setDeletingPhoto(false);
    }
  };

  const getKnownStudentColumns = (): Set<string> | null => {
    const known = new Set<string>();
    const schemaCols = schema?.tables?.['students']?.columns;
    if (schemaCols && schemaCols.length > 0) {
      for (const c of schemaCols) known.add(c.name);
    }
    if (students.length > 0) {
      for (const key of Object.keys(students[0])) known.add(key);
    }
    return known.size > 0 ? known : null;
  };

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!form.full_name.trim()) {
      setActionError('Student full name is required.');
      return;
    }

    const selectedMode = normalizeTransportMode(form.mode_of_transport);
    if (selectedMode === 'Bus' && !form.bus_no.trim()) {
      setActionError('Bus Number is required when Mode of Transport is Bus.');
      return;
    }

    // Resolve classes.id strictly from selected class_name and section
    let resolvedClassId = form.class_id;
    if (form.class_name) {
      const matched = findMatchingClassRow(form.class_name, form.section);
      if (!matched) {
        setActionError(
          `No matching class record found in classes for "${form.class_name}"${
            form.section ? ` section "${form.section}"` : ''
          }. Select a valid class and section.`,
        );
        return;
      }
      resolvedClassId = String(matched.id);
    } else {
      resolvedClassId = '';
    }

    const normalizedSr = form.sr_number.trim().toLowerCase();
    if (normalizedSr) {
      const duplicateSr = students.find(
        (s) =>
          String(s.sr_number ?? '').trim().toLowerCase() === normalizedSr &&
          (!editingStudent || String(s.id) !== String(editingStudent.id)),
      );
      if (duplicateSr) {
        setActionError(
          `SR Number "${form.sr_number.trim()}" is already assigned to ${getDisplayName(
            duplicateSr,
          )}. SR Numbers must be unique.`,
        );
        return;
      }
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const knownCols = getKnownStudentColumns();

      const houseValue = form.house.trim() || null;
      const modeValue = selectedMode || form.mode_of_transport.trim() || null;
      const busNoValue = modeValue === 'Bus' ? form.bus_no.trim() || null : null;

      // Strictly map only valid students table columns; never send section or class_name
      const candidatePayload: Record<string, any> = {
        full_name: form.full_name.trim(),
        admission_number: form.admission_number.trim() || null,
        sr_number: form.sr_number.trim() || null,
        roll_number: form.roll_number.trim() || null,
        class_id: resolvedClassId || null,
        gender: form.gender.trim() || null,
        date_of_birth: form.date_of_birth || null,
        blood_group: form.blood_group.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        is_active: form.is_active,
      };

      let payload: Record<string, any>;
      if (knownCols) {
        if (knownCols.has('student_name')) {
          candidatePayload.student_name = form.full_name.trim();
        }
        if (knownCols.has('name') && !knownCols.has('full_name') && !knownCols.has('student_name')) {
          candidatePayload.name = form.full_name.trim();
        }
        if (knownCols.has('status') && !knownCols.has('is_active')) {
          candidatePayload.status = form.is_active ? 'active' : 'inactive';
        }
        payload = Object.fromEntries(
          Object.entries(candidatePayload).filter(([key]) => knownCols.has(key)),
        );
      } else {
        payload = {
          full_name: candidatePayload.full_name,
          admission_number: candidatePayload.admission_number,
          class_id: candidatePayload.class_id,
          is_active: candidatePayload.is_active,
        };
        for (const key of [
          'sr_number',
          'roll_number',
          'gender',
          'date_of_birth',
          'blood_group',
          'email',
          'phone',
          'address',
        ]) {
          if (candidatePayload[key] !== null) {
            payload[key] = candidatePayload[key];
          }
        }
      }

      // Always include house, mode_of_transport, and bus_no in INSERT and UPDATE payloads
      payload.house = houseValue;
      payload.mode_of_transport = modeValue;
      payload.bus_no = busNoValue;

      if (editingStudent) {
        const { error: updErr } = await client
          .from('students')
          .update(payload)
          .eq('id', editingStudent.id);
        if (updErr) throw updErr;
        setActionNotice(`Updated student record for ${form.full_name.trim()}.`);
      } else {
        const { data: insertedStudent, error: insErr } = await client
          .from('students')
          .insert(payload)
          .select('*')
          .single();
        if (insErr) throw insErr;

        const studentName = form.full_name.trim();
        const enteredSr = form.sr_number.trim();
        let photoStatusSuffix = '';

        if (insertedStudent?.id && pendingAddPhotoFile && isAdmin) {
          try {
            await uploadOrReplaceStudentPhoto({
              studentId: insertedStudent.id,
              file: pendingAddPhotoFile,
              isAdmin,
            });
            photoStatusSuffix = ' Profile photo uploaded and linked.';
          } catch (photoErr) {
            const pErr = photoErr as StudentPhotoStorageError;
            if (pErr.needsMigration) {
              setPhotoMigrationNeeded(true);
            }
            photoStatusSuffix = ` Photo upload skipped (${pErr.message}).`;
          } finally {
            clearPendingAddPhoto();
          }
        }

        if (insertedStudent?.id && enteredSr) {
          try {
            const provRes = await provisionStudentAccounts({
              mode: 'single',
              studentId: String(insertedStudent.id),
            });
            if (provRes.created.length > 0) {
              setProvisionedCredentials(provRes.created);
              setActionNotice(
                `Added student ${studentName} and automatically created their Supabase Auth login account (SR: ${enteredSr}).${photoStatusSuffix}`,
              );
            } else if (provRes.failed.length > 0) {
              setActionNotice(
                `Added student ${studentName}. Student record saved, but automatic Auth account creation reported: ${provRes.failed[0].reason}${photoStatusSuffix}`,
              );
            } else {
              setActionNotice(`Added student ${studentName}.${photoStatusSuffix}`);
            }
          } catch (provErr) {
            const msg = provErr instanceof Error ? provErr.message : String(provErr);
            setActionNotice(
              `Added student ${studentName}. Automatic Auth account provisioning could not complete (${msg}); you can provision or retry it from Student Accounts.${photoStatusSuffix}`,
            );
          }
        } else {
          setActionNotice(
            `Added student ${studentName}. Add an SR Number and visit Student Accounts to provision their Auth login.${photoStatusSuffix}`,
          );
        }
      }

      setFormOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, editingStudent ? 'update student' : 'add student'));
    } finally {
      setSaving(false);
    }
  };

  const requestSoftDelete = (student: ErpRow) => {
    setActionError(null);
    if (!isAuthorizedAdmin || String(profile?.role ?? '').toLowerCase().trim() !== 'admin') {
      setActionError('Only authenticated School Admin users with the admin role can delete students.');
      return;
    }
    setStatusTarget({ student, mode: 'delete' });
  };

  const requestReactivate = (student: ErpRow) => {
    setActionError(null);
    if (!isAuthorizedAdmin || String(profile?.role ?? '').toLowerCase().trim() !== 'admin') {
      setActionError('Only authenticated School Admin users with the admin role can reactivate students.');
      return;
    }
    setStatusTarget({ student, mode: 'reactivate' });
  };

  const handleConfirmStudentStatus = async () => {
    if (!statusTarget) return;
    if (!isAuthorizedAdmin || String(profile?.role ?? '').toLowerCase().trim() !== 'admin') {
      setActionError('Authorization denied: active admin role is required to modify student records.');
      setStatusTarget(null);
      return;
    }

    setUpdatingStatus(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const client = requireSupabase();
      const nextActive = statusTarget.mode === 'reactivate';
      const studentId = statusTarget.student.id;
      const studentName = getDisplayName(statusTarget.student);

      // Soft delete only: update public.students.is_active = false (or true on reactivate);
      // never permanently delete so attendance, parent links, and historical records stay intact.
      const { error: err } = await client
        .from('students')
        .update({ is_active: nextActive })
        .eq('id', studentId);
      if (err) throw err;

      if (profileStudent && String(profileStudent.id) === String(studentId)) {
        setProfileStudent(null);
      }

      setActionNotice(
        nextActive
          ? `${studentName} has been reactivated and restored to the active student list.`
          : `${studentName} has been deleted (deactivated) while preserving attendance, parent links, and historical records.`,
      );
      setStatusTarget(null);
      await loadData();
    } catch (err) {
      setActionError(
        formatSupabaseError(
          err,
          statusTarget.mode === 'delete' ? 'delete (deactivate) student' : 'reactivate student',
        ),
      );
      setStatusTarget(null);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleLinkGuardian = async (e: FormEvent) => {
    e.preventDefault();
    if (!profileStudent || !guardianParentId) return;
    setLinkingGuardian(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'student_guardians',
        {
          student_id: profileStudent.id,
          parent_id: guardianParentId,
          relationship: guardianRelation.trim() || 'Guardian',
          relation: guardianRelation.trim() || 'Guardian',
          is_primary: false,
        },
        schema,
      );
      const { error: err } = await client.from('student_guardians').insert(payload);
      if (err) throw err;
      setGuardianParentId('');
      setActionNotice('Guardian relationship linked successfully.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'link parent to student'));
    } finally {
      setLinkingGuardian(false);
    }
  };

  const handleUnlinkGuardian = async (guardianId: string) => {
    setActionError(null);
    try {
      const client = requireSupabase();
      const { error: err } = await client
        .from('student_guardians')
        .delete()
        .eq('id', guardianId);
      if (err) throw err;
      setActionNotice('Guardian link removed.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'unlink parent from student'));
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'id',
      'full_name',
      'admission_number',
      'sr_number',
      'class',
      'roll_number',
      'house',
      'mode_of_transport',
      'bus_no',
      'gender',
      'date_of_birth',
      'status',
    ];
    const rows = filteredStudents.map((s) => [
      s.id,
      getDisplayName(s, ''),
      s.admission_number ?? '',
      s.sr_number ?? '',
      s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : '',
      s.roll_number ?? '',
      s.house ?? '',
      s.mode_of_transport ?? '',
      s.bus_no ?? '',
      s.gender ?? '',
      s.date_of_birth ?? '',
      getIsActive(s) ? 'Active' : 'Inactive',
    ]);
    downloadCsv(`students_export_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const handleImportCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setActionError(null);
    setActionNotice(null);

    try {
      const text = await file.text();
      const { rows } = parseCsvText(text);
      if (rows.length === 0) {
        setActionError('The selected CSV file contains no data rows.');
        return;
      }

      const knownCols = getKnownStudentColumns();
      const payloads = rows
        .filter((r) => Boolean(r.student_name || r.full_name || r.name))
        .map((r) => {
          let resolvedCid = r.class_id || null;
          if (!resolvedCid && r.class_name) {
            const matched = findMatchingClassRow(
              String(r.class_name).trim(),
              String(r.section ?? '').trim(),
            );
            if (matched) resolvedCid = matched.id;
          }

          const importedMode =
            normalizeTransportMode(r.mode_of_transport) ||
            (r.mode_of_transport ? String(r.mode_of_transport).trim() : null);
          const importedBusNo =
            importedMode === 'Bus' ? (r.bus_no ? String(r.bus_no).trim() : null) : null;

          const importedName = (r.student_name || r.full_name || r.name || '').trim();
          const base: Record<string, any> = {
            student_name: importedName,
            full_name: importedName,
            admission_number: r.admission_number || null,
            sr_number: r.sr_number || null,
            roll_number: r.roll_number || null,
            class_id: resolvedCid,
            gender: r.gender || null,
            date_of_birth: r.date_of_birth || null,
            email: r.email || null,
            phone: r.phone || null,
            is_active: r.status ? r.status.toLowerCase() !== 'inactive' : true,
          };
          let result: Record<string, any>;
          if (knownCols) {
            if (knownCols.has('name') && !knownCols.has('full_name') && !knownCols.has('student_name')) {
              base.name = importedName;
            }
            result = Object.fromEntries(
              Object.entries(base).filter(([key]) => knownCols.has(key)),
            );
          } else {
            result = Object.fromEntries(
              Object.entries(base).filter(([key, val]) => key !== 'student_name' && val !== null),
            );
          }
          result.house = r.house ? String(r.house).trim() : null;
          result.mode_of_transport = importedMode;
          result.bus_no = importedBusNo;
          return result;
        });

      if (payloads.length === 0) {
        setActionError('CSV must include a "student_name", "full_name", or "name" column.');
        return;
      }

      const client = requireSupabase();
      const { data: insertedRows, error: insErr } = await client
        .from('students')
        .insert(payloads)
        .select('*');
      if (insErr) throw insErr;

      const importedIdsWithSr = (insertedRows ?? [])
        .filter((r) => Boolean(String(r.sr_number ?? '').trim()))
        .map((r) => String(r.id));

      if (importedIdsWithSr.length > 0) {
        try {
          const provRes = await provisionStudentAccounts({
            mode: 'bulk',
            studentIds: importedIdsWithSr,
          });
          if (provRes.created.length > 0) {
            setProvisionedCredentials(provRes.created);
          }
          setActionNotice(
            `Imported ${payloads.length} student records and provisioned ${provRes.summary.accountsCreated} Auth account(s) (${provRes.summary.accountsFailed} failed).`,
          );
        } catch {
          setActionNotice(
            `Imported ${payloads.length} student records. Open Student Accounts to provision Auth logins for the imported students.`,
          );
        }
      } else {
        setActionNotice(`Imported ${payloads.length} student records into Supabase.`);
      }
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'import student CSV'));
    }
  };

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'admission',
      header: 'Admission / SR No.',
      sortable: true,
      sortValue: (s) => String(s.admission_number ?? s.sr_number ?? s.id ?? ''),
      render: (s) => (
        <div className="font-mono text-xs text-erp-ink-2 tabular-nums">
          <div>{s.admission_number ?? '—'}</div>
          {s.sr_number && <div className="text-erp-muted">SR: {s.sr_number}</div>}
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Student',
      sortable: true,
      sortValue: (s) => getDisplayName(s),
      render: (s) => {
        const sid = String(s.id ?? '');
        const displayName = getDisplayName(s);
        const signedPhotoUrl = photoUrlByStudentId[sid];
        return (
          <div className="flex items-center gap-3 min-w-0">
            <StudentAvatar
              name={displayName}
              src={signedPhotoUrl}
              size="sm"
              onClick={() => setPreviewPhotoStudent(s)}
              title={signedPhotoUrl ? `Preview photo for ${displayName}` : `Manage photo for ${displayName}`}
            />
            <div className="min-w-0">
              <p className="font-medium text-erp-ink truncate">{displayName}</p>
              {s.email && <p className="text-xs text-erp-muted truncate">{s.email}</p>}
            </div>
          </div>
        );
      },
    },
    {
      key: 'class',
      header: 'Class & Section',
      sortable: true,
      sortValue: (s) =>
        s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : 'Unassigned',
      render: (s) => (
        <span className="text-erp-ink-2">
          {s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'house',
      header: 'House',
      sortable: true,
      sortValue: (s) => String(s.house ?? ''),
      render: (s) => (
        <span className="text-erp-ink-2">
          {s.house ? String(s.house) : '—'}
        </span>
      ),
    },
    {
      key: 'transport',
      header: 'Transport & Bus Status',
      sortable: true,
      sortValue: (s) =>
        [
          normalizeTransportMode(s.mode_of_transport) || String(s.mode_of_transport ?? ''),
          String(s.bus_no ?? ''),
        ]
          .filter(Boolean)
          .join(' '),
      render: (s) => {
        const mode = normalizeTransportMode(s.mode_of_transport) || String(s.mode_of_transport ?? '');
        const savedBusNo = s.bus_no ? String(s.bus_no).trim() : '';
        if (!mode || mode === 'Self') {
          return <span className="text-erp-muted">Self</span>;
        }
        if (!savedBusNo) {
          return <span className="text-xs text-amber-800 dark:text-amber-200 font-medium">Bus (No Number)</span>;
        }

        const assign = assignmentByStudentId.get(String(s.id));
        const linkedBusFromAssign = assign ? busMap.get(String(assign.bus_id)) : null;
        const matchingBusByNum = buses.find(
          (b) => String(b.bus_number ?? b.number ?? '').trim().toLowerCase() === savedBusNo.toLowerCase()
        );
        const effectiveBus = linkedBusFromAssign ?? matchingBusByNum;

        return (
          <div className="text-xs space-y-0.5">
            <div className="font-medium text-erp-ink">Bus: {savedBusNo}</div>
            {effectiveBus ? (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-950/45 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                Linked (Bus {effectiveBus.bus_number ?? effectiveBus.number ?? savedBusNo})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-amber-50 dark:bg-amber-950/45 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-900 dark:text-amber-100">
                Pending Link
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'guardians',
      header: 'Linked Guardians',
      render: (s) => {
        const links = guardiansByStudent.get(String(s.id)) ?? [];
        if (links.length === 0) return <span className="text-xs text-erp-muted">None linked</span>;
        return (
          <span className="text-xs text-erp-ink-2">
            {links
              .map((g) => {
                const p = parentMap.get(String(g.parent_id));
                return p ? getDisplayName(p) : 'Parent';
              })
              .join(', ')}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (s) => (getIsActive(s) ? 'Active' : 'Inactive'),
      render: (s) => (
        <StatusText
          label={getIsActive(s) ? 'Active' : 'Inactive'}
          tone={getIsActive(s) ? 'success' : 'neutral'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => {
        const active = getIsActive(s);
        return (
          <div className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setProfileStudent(s)}
              className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
              title="View Student Details"
              aria-label={`View details for ${getDisplayName(s)}`}
            >
              <Eye className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => openEditModal(s)}
              className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
              title="Edit Student"
              aria-label={`Edit ${getDisplayName(s)}`}
            >
              <Edit3 className="h-4 w-4" />
            </button>
            {active ? (
              <button
                type="button"
                onClick={() => requestSoftDelete(s)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                title="Delete Student"
                aria-label={`Delete ${getDisplayName(s)}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => requestReactivate(s)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-erp-accent-text hover:bg-erp-surface-hover"
                title="Reactivate Student"
                aria-label={`Reactivate ${getDisplayName(s)}`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore</span>
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const profileGuardians = profileStudent
    ? guardiansByStudent.get(String(profileStudent.id)) ?? []
    : [];

  return (
    <div>
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handlePhotoFileSelected(e)}
      />
      <input
        ref={addPhotoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handlePendingAddPhotoSelected(e)}
      />

      <PageHeader
        title="Student Management"
        subtitle="Manage admissions, SR numbers, profile photos, class assignments, guardian links, and CSV records."
        actions={
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleImportCsv(e)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4" />
              <span>Import CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
            {onNavigate && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('roll-numbers')}
                  className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
                >
                  <ListOrdered className="h-4 w-4 text-erp-accent-text" />
                  <span>Roll Numbers</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('student-accounts')}
                  className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
                >
                  <UserCheck className="h-4 w-4 text-erp-accent-text" />
                  <span>Student Accounts</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Add Student</span>
            </button>
          </>
        }
      />

      {actionError && (
        <div className="mb-4 space-y-2">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
          {photoMigrationNeeded && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-4 py-3 text-xs text-amber-950 dark:text-amber-100">
              <span>
                Supabase Storage bucket <code className="font-mono">student-photos</code> or{' '}
                <code className="font-mono">students.photo_path</code> column is missing in your
                project. Run the non-destructive SQL migration once in Supabase SQL Editor.
              </span>
              <button
                type="button"
                onClick={() => setPhotoSqlModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
              >
                <Database className="h-3.5 w-3.5" />
                <span>View Storage SQL Setup</span>
              </button>
            </div>
          )}
        </div>
      )}

      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {provisionedCredentials.length > 0 && (
        <div className="mb-4 rounded-xl border border-erp-border bg-erp-surface p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3 border-b border-erp-border-subtle pb-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-erp-accent-text" />
              <div>
                <h3 className="text-sm font-semibold text-erp-ink">
                  Generated Student Login Credentials (One-Time Display)
                </h3>
                <p className="text-xs text-erp-muted">
                  Initial passwords use First Name + SR Number and are not saved in database tables.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProvisionedCredentials([])}
              className="rounded-lg p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
              aria-label="Dismiss generated credentials"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 divide-y divide-erp-border-subtle">
            {provisionedCredentials.map((cred) => {
              const isCopied = copiedCredentialId === cred.studentId;
              return (
                <div
                  key={cred.studentId}
                  className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-erp-ink">{cred.fullName}</span>
                    <span className="ml-3 text-erp-muted">
                      Login ID (SR):{' '}
                      <strong className="font-mono text-erp-accent-text">{cred.srNumber}</strong>
                    </span>
                    <span className="ml-3 text-erp-muted">
                      Initial Password:{' '}
                      <strong className="rounded bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 font-mono text-amber-950 dark:text-amber-100">
                        {cred.initialPassword}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const text = `Student: ${cred.fullName}\nLogin ID (SR Number): ${cred.srNumber}\nInitial Password: ${cred.initialPassword}`;
                      void navigator.clipboard.writeText(text).then(() => {
                        setCopiedCredentialId(cred.studentId);
                        window.setTimeout(() => setCopiedCredentialId(null), 2000);
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1">
          <button
            type="button"
            onClick={() => setStatusFilter('active')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              statusFilter === 'active'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            Active Students ({statusCounts.active})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('inactive')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              statusFilter === 'inactive'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            Inactive Students ({statusCounts.inactive})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              statusFilter === 'all'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            All ({statusCounts.all})
          </button>
        </div>
      </div>

      <DataTable
        rows={filteredStudents}
        columns={columns}
        rowKey={(s, idx) => String(s.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search by name, admission, house or bus no..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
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
              onChange={(e) => setStatusFilter(e.target.value as 'active' | 'inactive' | 'all')}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
              aria-label="Filter by status"
            >
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
              <option value="all">All Statuses</option>
            </select>
          </>
        }
        emptyTitle="No student records found"
        emptyDescription="No students match your current filter criteria, or the students table is empty."
        emptyAction={
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
          >
            <Plus className="h-4 w-4" />
            <span>Add First Student</span>
          </button>
        }
      />

      {/* Add / Edit Student Modal */}
      <Modal
        open={formOpen}
        title={editingStudent ? 'Edit Student Record' : 'Add New Student'}
        subtitle="Changes are validated and persisted to Supabase under active RLS policies."
        onClose={() => {
          clearPendingAddPhoto();
          setFormOpen(false);
        }}
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          {actionError && (
            <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
          )}

          {/* Student Profile Photo Section (Admin Only) */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-erp-border bg-erp-surface-2 p-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <StudentAvatar
                name={form.full_name || 'Student'}
                src={
                  editingStudent
                    ? photoUrlByStudentId[String(editingStudent.id)]
                    : pendingAddPhotoPreviewUrl
                }
                size="lg"
                onClick={
                  editingStudent ? () => setPreviewPhotoStudent(editingStudent) : undefined
                }
                title={editingStudent ? 'Preview student photo' : undefined}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-erp-ink">Student Profile Photo</p>
                <p className="mt-0.5 text-xs text-erp-muted">
                  JPG, PNG or WebP (max 5 MB) · Saved privately in Supabase Storage
                </p>
              </div>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {editingStudent ? (
                  <>
                    <button
                      type="button"
                      disabled={uploadingPhotoId === String(editingStudent.id)}
                      onClick={() => triggerPhotoPicker(editingStudent)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-60 whitespace-nowrap"
                    >
                      {uploadingPhotoId === String(editingStudent.id) ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          <span>Uploading...</span>
                        </>
                      ) : (
                        <>
                          <Camera className="h-3.5 w-3.5 text-erp-accent-text" />
                          <span>
                            {getStudentPhotoPath(editingStudent) ? 'Replace Photo' : 'Upload Photo'}
                          </span>
                        </>
                      )}
                    </button>
                    {getStudentPhotoPath(editingStudent) && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoStudent(editingStudent)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeletePhoto(editingStudent)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/55 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => addPhotoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap"
                    >
                      <Camera className="h-3.5 w-3.5 text-erp-accent-text" />
                      <span>{pendingAddPhotoFile ? 'Replace Selected' : 'Select Photo'}</span>
                    </button>
                    {pendingAddPhotoFile && (
                      <button
                        type="button"
                        onClick={clearPendingAddPhoto}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/55 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Full Name *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Admission No.</label>
              <input
                type="text"
                value={form.admission_number}
                onChange={(e) => setForm({ ...form, admission_number: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">SR Number</label>
              <input
                type="text"
                value={form.sr_number}
                onChange={(e) => setForm({ ...form, sr_number: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Class</label>
              <select
                value={form.class_name}
                onChange={(e) => handleClassNameChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Unassigned</option>
                {distinctClassNames.map((cname) => (
                  <option key={cname} value={cname}>
                    {cname}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Section</label>
              <select
                value={form.section}
                disabled={!form.class_name || availableSectionsForFormClass.length === 0}
                onChange={(e) => handleSectionChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none disabled:bg-erp-surface-2 disabled:text-erp-muted"
              >
                <option value="">
                  {!form.class_name
                    ? 'Select class first'
                    : availableSectionsForFormClass.length === 0
                    ? 'No sections'
                    : 'Select section'}
                </option>
                {availableSectionsForFormClass.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Roll Number</label>
              <input
                type="text"
                value={form.roll_number}
                onChange={(e) => setForm({ ...form, roll_number: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">House</label>
              {customHouseMode ? (
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={form.house}
                    onChange={(e) => setForm({ ...form, house: e.target.value })}
                    placeholder="Enter house name"
                    className="w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setCustomHouseMode(false)}
                    className="rounded-lg border border-erp-border px-2.5 py-2 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap"
                  >
                    List
                  </button>
                </div>
              ) : (
                <select
                  value={form.house}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setCustomHouseMode(true);
                      setForm({ ...form, house: '' });
                    } else {
                      setForm({ ...form, house: e.target.value });
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                >
                  <option value="">Select house</option>
                  {houseOptions.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                  <option value="__custom__">+ Other (Custom house)</option>
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Mode of Transport</label>
              <select
                value={form.mode_of_transport}
                onChange={(e) => {
                  const nextMode = e.target.value;
                  if (nextMode !== 'Bus') {
                    setCustomBusMode(false);
                  }
                  setForm({
                    ...form,
                    mode_of_transport: nextMode,
                    bus_no: nextMode === 'Bus' ? form.bus_no : '',
                  });
                }}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select mode</option>
                <option value="Self">Self</option>
                <option value="Bus">Bus</option>
              </select>
            </div>
            {form.mode_of_transport === 'Bus' && (
              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Bus Number *</label>
                {busNumberOptions.length > 0 && !customBusMode ? (
                  <select
                    required
                    value={form.bus_no}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomBusMode(true);
                        setForm({ ...form, bus_no: '' });
                      } else {
                        setForm({ ...form, bus_no: e.target.value });
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
                  >
                    <option value="">Select bus number</option>
                    {busNumberOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="__custom__">+ Other (Enter bus number)</option>
                  </select>
                ) : (
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={form.bus_no}
                      onChange={(e) => setForm({ ...form, bus_no: e.target.value })}
                      placeholder="Enter bus number"
                      className="w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
                    />
                    {busNumberOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomBusMode(false)}
                        className="rounded-lg border border-erp-border px-2.5 py-2 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap"
                      >
                        List
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Date of Birth</label>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Gender</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Blood Group</label>
              <input
                type="text"
                value={form.blood_group}
                onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                placeholder="e.g. O+"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Contact Phone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-2">
              <input
                id="student-active"
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 rounded border-erp-border text-erp-accent-text"
              />
              <label htmlFor="student-active" className="text-sm text-erp-ink-2">
                Student enrollment is active
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingStudent ? 'Save Changes' : 'Create Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Student Profile & Guardian Linking Modal */}
      <Modal
        open={Boolean(profileStudent)}
        title={profileStudent ? getDisplayName(profileStudent) : 'Student Profile'}
        subtitle={
          profileStudent
            ? `Admission: ${profileStudent.admission_number ?? '—'} · SR: ${profileStudent.sr_number ?? '—'}`
            : ''
        }
        onClose={() => setProfileStudent(null)}
      >
        {profileStudent && (
          <div className="space-y-6">
            {actionError && (
              <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
            )}

            {/* Profile Photo Banner & Admin Photo Management */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-erp-border bg-erp-surface-2 p-4">
              <div className="flex items-center gap-4 min-w-0">
                <StudentAvatar
                  name={getDisplayName(profileStudent)}
                  src={photoUrlByStudentId[String(profileStudent.id)]}
                  size="xl"
                  onClick={() => setPreviewPhotoStudent(profileStudent)}
                  title="Click to preview full photo"
                />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-erp-ink truncate">
                    {getDisplayName(profileStudent)}
                  </p>
                  <p className="mt-0.5 text-xs text-erp-muted">
                    {getStudentPhotoPath(profileStudent)
                      ? 'Profile photo linked in Supabase Storage'
                      : 'No photo uploaded · Showing default avatar'}
                  </p>
                </div>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={uploadingPhotoId === String(profileStudent.id)}
                    onClick={() => triggerPhotoPicker(profileStudent)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-3 py-1.5 text-xs font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60 whitespace-nowrap"
                  >
                    {uploadingPhotoId === String(profileStudent.id) ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Camera className="h-3.5 w-3.5" />
                        <span>
                          {getStudentPhotoPath(profileStudent) ? 'Replace Photo' : 'Upload Photo'}
                        </span>
                      </>
                    )}
                  </button>
                  {getStudentPhotoPath(profileStudent) && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewPhotoStudent(profileStudent)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeletePhoto(profileStudent)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/55 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Photo</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-xl border border-erp-border bg-erp-surface-2 p-4 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-erp-muted">Class &amp; Section</p>
                <p className="mt-0.5 font-medium text-erp-ink">
                  {profileStudent.class_id
                    ? getClassLabel(classMap.get(String(profileStudent.class_id)))
                    : 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Roll Number</p>
                <p className="mt-0.5 font-mono font-medium text-erp-ink tabular-nums">
                  {profileStudent.roll_number ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Status</p>
                <div className="mt-0.5">
                  <StatusText
                    label={getIsActive(profileStudent) ? 'Active' : 'Inactive'}
                    tone={getIsActive(profileStudent) ? 'success' : 'neutral'}
                  />
                </div>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Date of Birth</p>
                <p className="mt-0.5 font-medium text-erp-ink">
                  {formatDate(profileStudent.date_of_birth)}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Gender</p>
                <p className="mt-0.5 font-medium text-erp-ink">{profileStudent.gender ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Blood Group</p>
                <p className="mt-0.5 font-medium text-erp-ink">
                  {profileStudent.blood_group ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">House</p>
                <p className="mt-0.5 font-medium text-erp-ink">
                  {profileStudent.house ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Mode of Transport</p>
                <p className="mt-0.5 font-medium text-erp-ink">
                  {normalizeTransportMode(profileStudent.mode_of_transport) ||
                    profileStudent.mode_of_transport ||
                    '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-erp-muted">Bus &amp; Link Status</p>
                <div className="mt-0.5 font-mono text-sm">
                  {(() => {
                    const mode = normalizeTransportMode(profileStudent.mode_of_transport);
                    if (!mode || mode === 'Self') return <span>— (Self)</span>;
                    const savedBus = profileStudent.bus_no ? String(profileStudent.bus_no).trim() : '';
                    if (!savedBus) return <span>— (Bus unassigned)</span>;
                    const assign = assignmentByStudentId.get(String(profileStudent.id));
                    const linkedBusFromAssign = assign ? busMap.get(String(assign.bus_id)) : null;
                    const matchingBusByNum = buses.find(
                      (b) => String(b.bus_number ?? b.number ?? '').trim().toLowerCase() === savedBus.toLowerCase()
                    );
                    const effectiveBus = linkedBusFromAssign ?? matchingBusByNum;
                    return (
                      <div className="space-y-0.5">
                        <div className="font-medium text-erp-ink">Bus {savedBus}</div>
                        {effectiveBus ? (
                          <span className="text-xs text-emerald-700 dark:text-emerald-300 font-sans font-medium">Linked (Bus {effectiveBus.bus_number ?? effectiveBus.number ?? savedBus})</span>
                        ) : (
                          <span className="text-xs text-amber-800 dark:text-amber-200 font-sans font-medium">Pending Link</span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-erp-ink">Linked Parents / Guardians</h3>
              {profileGuardians.length === 0 ? (
                <p className="mt-2 text-sm text-erp-muted">
                  No parent accounts linked to this student yet.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-erp-border-subtle rounded-xl border border-erp-border">
                  {profileGuardians.map((g) => {
                    const parent = parentMap.get(String(g.parent_id));
                    return (
                      <li
                        key={String(g.id)}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                      >
                        <div>
                          <p className="font-medium text-erp-ink">
                            {parent ? getDisplayName(parent) : `Parent #${g.parent_id}`}
                          </p>
                          <p className="text-xs text-erp-muted">
                            {g.relationship ?? g.relation ?? 'Guardian'}
                            {parent?.phone ? ` · ${parent.phone}` : ''}
                            {parent?.email ? ` · ${parent.email}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUnlinkGuardian(String(g.id))}
                          className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
                          title="Unlink guardian"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <form onSubmit={handleLinkGuardian} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                <select
                  value={guardianParentId}
                  onChange={(e) => setGuardianParentId(e.target.value)}
                  className="flex-1 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                >
                  <option value="">Select parent account to link...</option>
                  {parents.map((p) => (
                    <option key={String(p.id)} value={String(p.id)}>
                      {getDisplayName(p)} {p.phone ? `(${p.phone})` : ''}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={guardianRelation}
                  onChange={(e) => setGuardianRelation(e.target.value)}
                  placeholder="Relationship"
                  className="w-full rounded-lg border border-erp-border px-3 py-2 text-sm sm:w-36 focus:border-erp-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!guardianParentId || linkingGuardian}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Link2 className="h-4 w-4" />
                  <span>{linkingGuardian ? 'Linking...' : 'Link'}</span>
                </button>
              </form>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-erp-border pt-4">
              <p className="text-xs text-erp-muted">
                Soft deleting sets <code className="font-mono">is_active = false</code> and preserves attendance, parent links, and historical records.
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = profileStudent;
                    setProfileStudent(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Edit Student</span>
                </button>
                {getIsActive(profileStudent) ? (
                  <button
                    type="button"
                    onClick={() => requestSoftDelete(profileStudent)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-red-800"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete Student</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => requestReactivate(profileStudent)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-3.5 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Reactivate Student</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.mode === 'delete' ? 'Delete Student Record' : 'Reactivate Student Record'
        }
        description={
          statusTarget?.mode === 'delete'
            ? `Are you sure you want to delete ${getDisplayName(
                statusTarget.student,
              )}? This performs a soft delete (is_active = false) so the student is removed from active lists while all attendance, parent links, and historical records remain preserved.`
            : statusTarget
            ? `Restore ${getDisplayName(
                statusTarget.student,
              )} to active status (is_active = true)?`
            : ''
        }
        confirmLabel={statusTarget?.mode === 'delete' ? 'Delete Student' : 'Reactivate Student'}
        variant={statusTarget?.mode === 'delete' ? 'danger' : 'primary'}
        loading={updatingStatus}
        onConfirm={handleConfirmStudentStatus}
        onCancel={() => setStatusTarget(null)}
      />

      {/* Full-Size Student Photo Preview Modal */}
      <Modal
        open={Boolean(previewPhotoStudent)}
        title={previewPhotoStudent ? getDisplayName(previewPhotoStudent) : 'Student Photo'}
        subtitle={
          previewPhotoStudent
            ? `${
                previewPhotoStudent.class_id
                  ? getClassLabel(classMap.get(String(previewPhotoStudent.class_id)))
                  : 'Unassigned'
              } · SR: ${previewPhotoStudent.sr_number ?? '—'}`
            : ''
        }
        maxWidthClass="max-w-lg"
        onClose={() => setPreviewPhotoStudent(null)}
      >
        {previewPhotoStudent && (
          <div className="space-y-5">
            <div className="flex flex-col items-center justify-center rounded-xl border border-erp-border bg-erp-surface-2 p-6">
              {photoUrlByStudentId[String(previewPhotoStudent.id)] ? (
                <img
                  src={photoUrlByStudentId[String(previewPhotoStudent.id)]}
                  alt={`${getDisplayName(previewPhotoStudent)} profile photo`}
                  referrerPolicy="no-referrer"
                  className="max-h-80 w-auto rounded-xl border border-erp-border object-contain shadow-sm"
                />
              ) : (
                <div className="flex flex-col items-center text-center">
                  <StudentAvatar
                    name={getDisplayName(previewPhotoStudent)}
                    src={null}
                    size="2xl"
                  />
                  <p className="mt-3 text-sm font-medium text-erp-ink">No Photo Uploaded</p>
                  <p className="mt-1 text-xs text-erp-muted">
                    Default avatar is displayed until a School Admin uploads a profile photo.
                  </p>
                </div>
              )}
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-erp-border-subtle pt-4">
                <button
                  type="button"
                  disabled={uploadingPhotoId === String(previewPhotoStudent.id)}
                  onClick={() => triggerPhotoPicker(previewPhotoStudent)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-3.5 py-2 text-xs font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60 whitespace-nowrap"
                >
                  {uploadingPhotoId === String(previewPhotoStudent.id) ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      <span>
                        {getStudentPhotoPath(previewPhotoStudent)
                          ? 'Replace Photo'
                          : 'Upload Photo'}
                      </span>
                    </>
                  )}
                </button>
                {getStudentPhotoPath(previewPhotoStudent) && (
                  <button
                    type="button"
                    onClick={() => requestDeletePhoto(previewPhotoStudent)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Photo</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Confirm Delete Photo Dialog */}
      <ConfirmDialog
        open={Boolean(deletePhotoTarget)}
        title="Delete Student Profile Photo"
        description={
          deletePhotoTarget
            ? `Remove the profile photo for ${getDisplayName(
                deletePhotoTarget,
              )} from Supabase Storage? The student record and all academic details remain untouched, and a default avatar will be shown instead.`
            : ''
        }
        confirmLabel="Delete Photo"
        variant="danger"
        loading={deletingPhoto}
        onConfirm={handleConfirmDeletePhoto}
        onCancel={() => setDeletePhotoTarget(null)}
      />

      {/* Optional Supabase Storage SQL Setup Dialog */}
      <Modal
        open={photoSqlModalOpen}
        title="Supabase Storage & Photo Column Setup"
        subtitle="Non-destructive SQL migration for student-photos private bucket, photo_path column, and Admin-only write policies."
        onClose={() => setPhotoSqlModalOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-xs text-erp-muted">
            Run this script once in your Supabase Dashboard SQL Editor. It adds{' '}
            <code className="font-mono text-erp-ink">students.photo_path</code>, creates the
            private <code className="font-mono text-erp-ink">student-photos</code> bucket, and
            restricts uploads, replacements, and deletions strictly to active School Admin users.
          </p>
          <pre className="max-h-72 overflow-auto rounded-xl border border-erp-border bg-erp-surface-2 p-3.5 font-mono text-[11px] leading-relaxed text-erp-ink-2">
            {STUDENT_PHOTO_SQL_MIGRATION}
          </pre>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(STUDENT_PHOTO_SQL_MIGRATION).then(() => {
                  setPhotoSqlCopied(true);
                  window.setTimeout(() => setPhotoSqlCopied(false), 2000);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-xs font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
            >
              {photoSqlCopied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied SQL</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy SQL Script</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
