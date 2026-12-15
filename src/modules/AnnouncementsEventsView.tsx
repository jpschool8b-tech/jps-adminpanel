import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Edit3, Globe, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, formatDate, formatDateTime } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function AnnouncementsEventsView() {
  const { user, schema } = useAuth();
  const [tab, setTab] = useState<'announcements' | 'events'>('announcements');
  const [announcements, setAnnouncements] = useState<ErpRow[]>([]);
  const [events, setEvents] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [publishFilter, setPublishFilter] = useState<'all' | 'published' | 'unpublished'>('all');

  const [annModal, setAnnModal] = useState(false);
  const [editingAnn, setEditingAnn] = useState<ErpRow | null>(null);
  const [annForm, setAnnForm] = useState({
    title: '',
    content: '',
    target_audience: 'all',
    is_published: true,
  });

  const [evModal, setEvModal] = useState(false);
  const [editingEv, setEditingEv] = useState<ErpRow | null>(null);
  const [evForm, setEvForm] = useState({
    title: '',
    description: '',
    event_date: '',
    location: '',
    target_audience: 'all',
    is_published: true,
  });

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    table: 'announcements' | 'events';
    row: ErpRow;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [aRes, eRes] = await Promise.all([
        client.from('announcements').select('*').order('created_at', { ascending: false }),
        client.from('events').select('*'),
      ]);
      if (aRes.error) throw aRes.error;
      if (eRes.error) throw eRes.error;
      setAnnouncements(aRes.data ?? []);
      setEvents(eRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load announcements and events'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isRowPublished = (r: ErpRow): boolean => {
    if (typeof r.is_published === 'boolean') return r.is_published;
    if (typeof r.published === 'boolean') return r.published;
    if (typeof r.status === 'string') return r.status.toLowerCase() === 'published';
    return true;
  };

  const filteredAnnouncements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return announcements.filter((a) => {
      const pub = isRowPublished(a);
      if (publishFilter === 'published' && !pub) return false;
      if (publishFilter === 'unpublished' && pub) return false;
      if (!q) return true;
      return `${a.title ?? ''} ${a.content ?? a.body ?? ''} ${a.target_audience ?? a.target_role ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [announcements, publishFilter, search]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      const pub = isRowPublished(e);
      if (publishFilter === 'published' && !pub) return false;
      if (publishFilter === 'unpublished' && pub) return false;
      if (!q) return true;
      return `${e.title ?? e.name ?? ''} ${e.description ?? ''} ${e.location ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [events, publishFilter, search]);

  const handleSaveAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!annForm.title.trim()) {
      setActionError('Announcement title is required.');
      return;
    }
    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'announcements',
        {
          title: annForm.title.trim(),
          content: annForm.content.trim() || null,
          body: annForm.content.trim() || null,
          message: annForm.content.trim() || null,
          target_audience: annForm.target_audience,
          target_role: annForm.target_audience,
          audience: annForm.target_audience,
          is_published: annForm.is_published,
          published: annForm.is_published,
          status: annForm.is_published ? 'published' : 'draft',
          published_at: annForm.is_published ? new Date().toISOString() : null,
          created_by: user?.id ?? null,
        },
        schema,
      );

      if (editingAnn) {
        const { error: err } = await client
          .from('announcements')
          .update(payload)
          .eq('id', editingAnn.id);
        if (err) throw err;
        setActionNotice('Announcement updated.');
      } else {
        const { error: err } = await client.from('announcements').insert(payload);
        if (err) throw err;
        setActionNotice('Announcement created.');
      }
      setAnnModal(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save announcement'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!evForm.title.trim()) {
      setActionError('Event title is required.');
      return;
    }
    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'events',
        {
          title: evForm.title.trim(),
          name: evForm.title.trim(),
          description: evForm.description.trim() || null,
          event_date: evForm.event_date || null,
          start_date: evForm.event_date || null,
          date: evForm.event_date || null,
          location: evForm.location.trim() || null,
          target_audience: evForm.target_audience,
          target_role: evForm.target_audience,
          is_published: evForm.is_published,
          published: evForm.is_published,
          status: evForm.is_published ? 'published' : 'draft',
        },
        schema,
      );

      if (editingEv) {
        const { error: err } = await client.from('events').update(payload).eq('id', editingEv.id);
        if (err) throw err;
        setActionNotice('Event updated.');
      } else {
        const { error: err } = await client.from('events').insert(payload);
        if (err) throw err;
        setActionNotice('Event created.');
      }
      setEvModal(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save event'));
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (table: 'announcements' | 'events', row: ErpRow) => {
    setActionError(null);
    try {
      const client = requireSupabase();
      const next = !isRowPublished(row);
      const payload = filterPayloadBySchema(
        table,
        {
          is_published: next,
          published: next,
          status: next ? 'published' : 'draft',
          published_at: next ? new Date().toISOString() : null,
        },
        schema,
      );
      const { error: err } = await client.from(table).update(payload).eq('id', row.id);
      if (err) throw err;
      setActionNotice(`${table === 'announcements' ? 'Announcement' : 'Event'} ${next ? 'published' : 'unpublished'}.`);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, `toggle publish status on ${table}`));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const { error: err } = await client
        .from(deleteTarget.table)
        .delete()
        .eq('id', deleteTarget.row.id);
      if (err) throw err;
      setDeleteTarget(null);
      setActionNotice('Record deleted.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, `delete ${deleteTarget.table} record`));
    } finally {
      setDeleting(false);
    }
  };

  const annColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'title',
      header: 'Announcement',
      render: (a) => (
        <div className="max-w-lg">
          <p className="font-medium text-erp-ink">{a.title ?? 'Untitled'}</p>
          {(a.content || a.body || a.message) && (
            <p className="truncate text-xs text-erp-muted">{a.content ?? a.body ?? a.message}</p>
          )}
        </div>
      ),
    },
    {
      key: 'audience',
      header: 'Audience',
      render: (a) => (
        <span className="capitalize text-erp-ink-2">
          {a.target_audience ?? a.target_role ?? a.audience ?? 'All'}
        </span>
      ),
    },
    {
      key: 'created',
      header: 'Created',
      sortable: true,
      sortValue: (a) => String(a.created_at ?? ''),
      render: (a) => (
        <span className="font-mono text-xs text-erp-muted tabular-nums">
          {formatDateTime(a.created_at)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => (
        <StatusText
          label={isRowPublished(a) ? 'Published' : 'Unpublished'}
          tone={isRowPublished(a) ? 'success' : 'warning'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (a) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => void togglePublish('announcements', a)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title={isRowPublished(a) ? 'Unpublish' : 'Publish'}
          >
            <Globe className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingAnn(a);
              setAnnForm({
                title: String(a.title ?? ''),
                content: String(a.content ?? a.body ?? a.message ?? ''),
                target_audience: String(a.target_audience ?? a.target_role ?? a.audience ?? 'all'),
                is_published: isRowPublished(a),
              });
              setAnnModal(true);
            }}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Edit"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDeleteTarget({ table: 'announcements', row: a })}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  const evColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'title',
      header: 'Event',
      render: (e) => (
        <div className="max-w-md">
          <p className="font-medium text-erp-ink">{e.title ?? e.name ?? 'Untitled Event'}</p>
          {e.description && <p className="truncate text-xs text-erp-muted">{e.description}</p>}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Event Date',
      sortable: true,
      sortValue: (e) => String(e.event_date ?? e.start_date ?? e.date ?? ''),
      render: (e) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDate(e.event_date ?? e.start_date ?? e.date)}
        </span>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (e) => <span className="text-erp-ink-2">{e.location ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) => (
        <StatusText
          label={isRowPublished(e) ? 'Published' : 'Unpublished'}
          tone={isRowPublished(e) ? 'success' : 'warning'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (e) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => void togglePublish('events', e)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title={isRowPublished(e) ? 'Unpublish' : 'Publish'}
          >
            <Globe className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingEv(e);
              setEvForm({
                title: String(e.title ?? e.name ?? ''),
                description: String(e.description ?? ''),
                event_date: String(e.event_date ?? e.start_date ?? e.date ?? '').slice(0, 10),
                location: String(e.location ?? ''),
                target_audience: String(e.target_audience ?? e.target_role ?? 'all'),
                is_published: isRowPublished(e),
              });
              setEvModal(true);
            }}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Edit"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDeleteTarget({ table: 'events', row: e })}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Announcements & Events"
        subtitle="Publish school notices by target audience and manage published or draft campus events."
        actions={
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              if (tab === 'announcements') {
                setEditingAnn(null);
                setAnnForm({ title: '', content: '', target_audience: 'all', is_published: true });
                setAnnModal(true);
              } else {
                setEditingEv(null);
                setEvForm({
                  title: '',
                  description: '',
                  event_date: '',
                  location: '',
                  target_audience: 'all',
                  is_published: true,
                });
                setEvModal(true);
              }
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{tab === 'announcements' ? 'New Announcement' : 'New Event'}</span>
          </button>
        }
      />

      <div className="mb-5 flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('announcements')}
          className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'announcements' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Announcements ({announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('events')}
          className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'events' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          School Events ({events.length})
        </button>
      </div>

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

      <DataTable
        rows={tab === 'announcements' ? filteredAnnouncements : filteredEvents}
        columns={tab === 'announcements' ? annColumns : evColumns}
        rowKey={(r, idx) => String(r.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder={tab === 'announcements' ? 'Search announcements...' : 'Search events...'}
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <select
            value={publishFilter}
            onChange={(e) => setPublishFilter(e.target.value as any)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
          >
            <option value="all">All Records</option>
            <option value="published">Published Only</option>
            <option value="unpublished">Unpublished / Drafts</option>
          </select>
        }
        emptyTitle={tab === 'announcements' ? 'No announcements found' : 'No events found'}
        emptyDescription="Create a record or change the publish visibility filter."
      />

      {/* Announcement Modal */}
      <Modal
        open={annModal}
        title={editingAnn ? 'Edit Announcement' : 'Create Announcement'}
        onClose={() => setAnnModal(false)}
      >
        <form onSubmit={handleSaveAnnouncement} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Title *</label>
            <input
              type="text"
              required
              value={annForm.title}
              onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Target Audience</label>
            <select
              value={annForm.target_audience}
              onChange={(e) => setAnnForm({ ...annForm, target_audience: e.target.value })}
              className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            >
              <option value="all">All School Community</option>
              <option value="parents">Parents Only</option>
              <option value="teachers">Teachers Only</option>
              <option value="students">Students Only</option>
              <option value="admin">Administration</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Message Content</label>
            <textarea
              rows={4}
              value={annForm.content}
              onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })}
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              id="ann-pub"
              type="checkbox"
              checked={annForm.is_published}
              onChange={(e) => setAnnForm({ ...annForm, is_published: e.target.checked })}
              className="h-4 w-4 rounded border-erp-border text-erp-accent-text"
            />
            <label htmlFor="ann-pub" className="text-sm text-erp-ink-2">
              Publish immediately
            </label>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setAnnModal(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Announcement'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Event Modal */}
      <Modal
        open={evModal}
        title={editingEv ? 'Edit Event' : 'Create School Event'}
        onClose={() => setEvModal(false)}
      >
        <form onSubmit={handleSaveEvent} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Event Title *</label>
              <input
                type="text"
                required
                value={evForm.title}
                onChange={(e) => setEvForm({ ...evForm, title: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Event Date</label>
              <input
                type="date"
                value={evForm.event_date}
                onChange={(e) => setEvForm({ ...evForm, event_date: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Location</label>
              <input
                type="text"
                value={evForm.location}
                onChange={(e) => setEvForm({ ...evForm, location: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Description</label>
              <textarea
                rows={3}
                value={evForm.description}
                onChange={(e) => setEvForm({ ...evForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-2">
              <input
                id="ev-pub"
                type="checkbox"
                checked={evForm.is_published}
                onChange={(e) => setEvForm({ ...evForm, is_published: e.target.checked })}
                className="h-4 w-4 rounded border-erp-border text-erp-accent-text"
              />
              <label htmlFor="ev-pub" className="text-sm text-erp-ink-2">
                Publish event to calendar
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setEvModal(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Event'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Record"
        description="Are you sure you want to permanently remove this item from Supabase?"
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
