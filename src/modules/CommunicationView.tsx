import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { isClassTeacherAssignmentRow } from '../lib/classTeacherUtils';
import { formatDateTime, getClassLabel, getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function CommunicationView() {
  const [messages, setMessages] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);
  const [parents, setParents] = useState<ErpRow[]>([]);
  const [pins, setPins] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rlsNotice, setRlsNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRlsNotice(null);
    try {
      const client = requireSupabase();
      const [msgRes, aRes, cRes, tRes, pRes, pinRes] = await Promise.all([
        client.from('messages').select('*').order('created_at', { ascending: false }).limit(100),
        client.from('class_teacher_assignments').select('*'),
        client.from('classes').select('*'),
        client.from('teachers').select('*'),
        client.from('parents').select('*'),
        client.from('parent_message_pins').select('*'),
      ]);

      if (msgRes.error) {
        setRlsNotice(formatSupabaseError(msgRes.error, 'read parent–teacher message logs'));
        setMessages([]);
      } else {
        setMessages(msgRes.data ?? []);
      }

      setAssignments(aRes.data ?? []);
      setClasses(cRes.data ?? []);
      setTeachers(tRes.data ?? []);
      setParents(pRes.data ?? []);
      setPins(pinRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load communication workflow'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => new Map(classes.map((c) => [String(c.id), c])), [classes]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [String(t.id), t])), [teachers]);
  const parentMap = useMemo(() => new Map(parents.map((p) => [String(p.id), p])), [parents]);

  const classTeacherIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of assignments) {
      if (isClassTeacherAssignmentRow(a) && a.teacher_id) set.add(String(a.teacher_id));
    }
    return set;
  }, [assignments]);

  const activePinParents = useMemo(() => {
    const set = new Set<string>();
    for (const p of pins) {
      if (p.parent_id && p.is_active !== false) set.add(String(p.parent_id));
    }
    return set;
  }, [pins]);

  // Only show threads associated with verified Class Teachers (never Subject Teacher channels)
  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (m.teacher_id && classTeacherIds.size > 0 && !classTeacherIds.has(String(m.teacher_id))) {
        return false;
      }
      if (!q) return true;
      const p = parentMap.get(String(m.parent_id));
      const t = teacherMap.get(String(m.teacher_id));
      const hay = [
        p ? getDisplayName(p) : '',
        t ? getDisplayName(t) : '',
        m.subject,
        m.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [messages, classTeacherIds, search, parentMap, teacherMap]);

  const channelColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'class',
      header: 'Authorized Class Channel',
      sortable: true,
      sortValue: (a) => getClassLabel(classMap.get(String(a.class_id))),
      render: (a) => (
        <span className="font-medium text-erp-ink">
          {getClassLabel(classMap.get(String(a.class_id)))}
        </span>
      ),
    },
    {
      key: 'teacher',
      header: 'Designated Class Teacher',
      render: (a) => {
        const t = teacherMap.get(String(a.teacher_id));
        return (
          <div className="flex items-center gap-1.5 text-erp-ink">
            <ShieldCheck className="h-3.5 w-3.5 text-erp-accent-text" />
            <span>{t ? getDisplayName(t) : `Teacher #${a.teacher_id}`}</span>
          </div>
        );
      },
    },
    {
      key: 'isolation',
      header: 'Access Policy',
      render: () => (
        <StatusText label="Class Teacher & Parent Only" tone="info" />
      ),
    },
  ];

  const messageColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      sortable: true,
      sortValue: (m) => String(m.created_at ?? ''),
      render: (m) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDateTime(m.created_at)}
        </span>
      ),
    },
    {
      key: 'parent',
      header: 'Parent',
      render: (m) => {
        const p = parentMap.get(String(m.parent_id));
        const hasPin = m.parent_id ? activePinParents.has(String(m.parent_id)) : false;
        return (
          <div>
            <p className="font-medium text-erp-ink">
              {p ? getDisplayName(p) : `Parent #${m.parent_id ?? '—'}`}
            </p>
            <p className="text-xs text-erp-muted">
              {hasPin ? '4-digit PIN active' : 'PIN status unverified'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'teacher',
      header: 'Class Teacher',
      render: (m) => {
        const t = teacherMap.get(String(m.teacher_id));
        return (
          <span className="text-erp-ink">
            {t ? getDisplayName(t) : m.teacher_id ? `Teacher #${m.teacher_id}` : '—'}
          </span>
        );
      },
    },
    {
      key: 'privacy',
      header: 'Message Privacy',
      render: (m) => (
        <div className="inline-flex items-center gap-1.5 text-xs text-erp-ink-2">
          <Lock className="h-3.5 w-3.5 text-erp-accent-text" />
          <span>{m.subject ? m.subject : 'Private thread metadata'}</span>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Parent–Teacher Communication"
        subtitle="Authorized Parent–Class Teacher channel oversight. Private conversations remain strictly isolated from Subject Teachers."
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void loadData()} />
        </div>
      )}

      {rlsNotice && (
        <div className="mb-6 rounded-xl border border-erp-border bg-erp-surface p-4 text-sm text-erp-ink-2">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-erp-accent-text" />
            <div>
              <p className="font-semibold text-erp-ink">Private Message Isolation Enforced by RLS</p>
              <p className="mt-1 text-erp-ink-2">{rlsNotice}</p>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-6">
        <section>
          <h2 className="mb-3 text-base font-semibold text-erp-ink">
            Authorized Class Teacher Channels ({assignments.length})
          </h2>
          <DataTable
            rows={assignments.filter((a) => a.is_active !== false)}
            columns={channelColumns}
            rowKey={(a, idx) => String(a.id ?? idx)}
            loading={loading}
            pageSize={6}
            emptyTitle="No Class Teacher channels assigned"
            emptyDescription="Assign a Class Teacher in Teacher or Class Management to enable authorized parent messaging."
          />
        </section>

        <section>
          <h2 className="mb-3 text-base font-semibold text-erp-ink">
            Authorized Communication Audit ({filteredMessages.length})
          </h2>
          <DataTable
            rows={filteredMessages}
            columns={messageColumns}
            rowKey={(m, idx) => String(m.id ?? idx)}
            loading={loading}
            searchPlaceholder="Filter by parent or Class Teacher..."
            searchValue={search}
            onSearchChange={setSearch}
            emptyTitle="No accessible message logs"
            emptyDescription="Either no messages exist yet, or Supabase RLS restricts admin access to private conversation payloads."
          />
        </section>
      </div>
    </div>
  );
}
