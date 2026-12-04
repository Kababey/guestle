import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  Eye,
  ExternalLink,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { isFieldVisible, type FormField } from '@shared/settings';
import type { Guest, GuestFilter, ImportResult, ImportRow, Page, Stats, TicketStatus } from '@shared/types';
import { isAdmin, useUser } from '@/components/layout/AppShell';
import { CustomField, useFieldError } from '@/components/RegistrationForm';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  Switch,
  cx,
} from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { guessColumns, hasHeader, parseCsv, splitName, type Column } from '@/lib/csv';
import { useI18n, useT } from '@/lib/i18n';
import { usePublicEvent, useSettings } from '@/lib/queries';

export default function GuestsPage() {
  const { t, number } = useI18n();
  const user = useUser();
  const admin = isAdmin(user);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim());
  const [filter, setFilter] = useState<GuestFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const { data: event } = usePublicEvent();
  const { data: settings } = useSettings(admin);
  const fields = settings?.registration.fields ?? event?.registration.fields ?? [];
  const staffFields = (settings?.registration.fields ?? []).filter(f => f.showToStaff);
  const stats = useQuery({ queryKey: ['stats'], queryFn: () => api.get<Stats>('/admin/stats'), enabled: admin });
  const pendingTickets = stats.data?.tickets.pending ?? 0;

  useEffect(() => setTitle(t('Guests')), [t]);

  const list = useInfiniteQuery({
    queryKey: ['guests', query, filter],
    queryFn: ({ pageParam }) => api.get<Page<Guest>>(`/guests?${new URLSearchParams({ q: query, filter, page: String(pageParam), pageSize: '50' })}`),
    initialPageParam: 1,
    getNextPageParam: last => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    placeholderData: prev => prev,
  });
  const guests = list.data?.pages.flatMap(p => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  const sendPending = useMutation({
    mutationFn: () => api.post<{ queued: number }>('/guests/send-tickets', { scope: 'pending' }),
    onSuccess: r => {
      toast.success(t('{n} tickets queued for sending', { n: r.queued }));
      qc.invalidateQueries({ queryKey: ['guests'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      setConfirmSend(false);
    },
    onError: err => toast.error(errorMessage(err)),
  });

  const filters: { value: GuestFilter; label: string }[] = [
    { value: 'all', label: t('All') },
    { value: 'checked_in', label: t('Checked in') },
    { value: 'not_checked_in', label: t('Not arrived') },
    ...(admin
      ? ([
          { value: 'ticket_pending', label: t('Ticket not sent') },
          { value: 'ticket_failed', label: t('Email failed') },
        ] as const)
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t('Guests')}
        description={list.data ? (total === 1 ? t('1 guest') : t('{n} guests', { n: number(total) })) : undefined}
        actions={
          admin && (
            <>
              <a href="/api/guests/export.csv" className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-4 text-sm font-medium shadow-sm hover:bg-surface-2">
                <Download className="size-4" />
                <span className="hidden sm:inline">{t('Export')}</span>
              </a>
              <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>
                <span className="hidden sm:inline">{t('Import')}</span>
              </Button>
              {pendingTickets > 0 && (
                <Button variant="secondary" icon={<Send className="size-4" />} onClick={() => setConfirmSend(true)}>
                  {t('Send {n} tickets', { n: pendingTickets })}
                </Button>
              )}
              <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
                {t('Add guest')}
              </Button>
            </>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
          <Input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search name, email or ticket code')} className="h-11 pl-9" />
        </div>
        <Segmented value={filter} onChange={setFilter} options={filters} />
      </div>

      <Card padded={false} className="overflow-hidden">
        {list.isLoading ? (
          <LoadingBlock />
        ) : guests.length === 0 ? (
          <EmptyState
            icon={<Users className="size-6" />}
            title={query || filter !== 'all' ? t('No guests match') : t('No guests yet')}
            description={query || filter !== 'all' ? t('Try a different search or filter.') : t('Registrations from your event page appear here.')}
          />
        ) : (
          <>
            {/* Desktop table */}
            <table className="hidden w-full text-sm md:table">
              <thead className="border-b border-line bg-surface-2/60 text-left text-xs font-medium text-subtle">
                <tr>
                  <th className="px-5 py-3 font-medium">{t('Name')}</th>
                  {staffFields.slice(0, 2).map(f => (
                    <th key={f.id} className="px-3 py-3 font-medium">
                      {f.label}
                    </th>
                  ))}
                  <th className="px-3 py-3 font-medium">{t('Ticket')}</th>
                  <th className="px-5 py-3 text-right font-medium">{t('Check-in')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {guests.map(g => (
                  <tr key={g.id} onClick={() => setOpenId(g.id)} className="cursor-pointer transition hover:bg-surface-2/60">
                    <td className="px-5 py-3">
                      <button type="button" className="text-left font-medium hover:underline" onClick={() => setOpenId(g.id)}>
                        {g.firstName} {g.lastName}
                      </button>
                      <p className="text-[13px] text-subtle">{g.email}</p>
                    </td>
                    {staffFields.slice(0, 2).map(f => (
                      <td key={f.id} className="max-w-48 truncate px-3 py-3 text-muted">
                        {g.answers[f.id] ?? '—'}
                      </td>
                    ))}
                    <td className="px-3 py-3">
                      <TicketBadge status={g.ticketStatus} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <CheckinBadge guest={g} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile list */}
            <ul className="divide-y divide-line md:hidden">
              {guests.map(g => (
                <li key={g.id}>
                  <button onClick={() => setOpenId(g.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-surface-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {g.firstName} {g.lastName}
                      </p>
                      <p className="truncate text-[13px] text-subtle">
                        {[staffFields[0] && g.answers[staffFields[0].id], g.email].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <CheckinBadge guest={g} compact />
                  </button>
                </li>
              ))}
            </ul>

            {list.hasNextPage && (
              <div className="border-t border-line p-3 text-center">
                <Button variant="ghost" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  {t('Load more')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      {openId && <GuestDialog id={openId} fields={settings?.registration.fields ?? fields} onClose={() => setOpenId(null)} />}
      {adding && <GuestFormDialog fields={fields} onClose={() => setAdding(false)} />}
      {importing && <ImportDialog fields={fields} onClose={() => setImporting(false)} />}
      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => sendPending.mutate()}
        loading={sendPending.isPending}
        title={t('Send {n} tickets?', { n: pendingTickets })}
        description={t('Every guest who has not received a ticket yet gets one by email. Emails go out in batches, so large lists can take a few minutes.')}
        confirmLabel={t('Send tickets')}
        cancelLabel={t('Cancel')}
      />
    </>
  );
}

export function TicketBadge({ status }: { status: TicketStatus }) {
  const t = useT();
  const map = {
    pending: { tone: 'neutral', label: t('Not sent') },
    queued: { tone: 'info', label: t('Sending') },
    sent: { tone: 'success', label: t('Sent') },
    failed: { tone: 'danger', label: t('Failed') },
  } as const;
  return (
    <Badge tone={map[status].tone} dot>
      {map[status].label}
    </Badge>
  );
}

function CheckinBadge({ guest, compact }: { guest: Guest; compact?: boolean }) {
  const { t, dateTime } = useI18n();
  if (!guest.checkedInAt) return <span className="text-[13px] text-subtle">{compact ? '' : t('Not arrived')}</span>;
  return (
    <Badge tone="success">
      <CheckCircle2 className="size-3.5" />
      {compact ? dateTime(guest.checkedInAt, { hour: '2-digit', minute: '2-digit' }) : dateTime(guest.checkedInAt)}
    </Badge>
  );
}

// ── Guest detail ──────────────────────────────────────────────────────────────

function GuestDialog({ id, fields, onClose }: { id: string; fields: FormField[]; onClose: () => void }) {
  const { t, dateTime } = useI18n();
  const user = useUser();
  const admin = isAdmin(user);
  const qc = useQueryClient();
  const [reveal, setReveal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'regenerate' | null>(null);
  const { data: g, isLoading } = useQuery({
    queryKey: ['guest', id, reveal],
    queryFn: () => api.get<Guest>(`/guests/${id}${reveal ? '?reveal=1' : ''}`),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['guests'] });
    qc.invalidateQueries({ queryKey: ['guest', id] });
    qc.invalidateQueries({ queryKey: ['stats'] });
  };
  const act = useMutation({
    mutationFn: async (action: 'checkin' | 'undo' | 'send' | 'regenerate' | 'delete') => {
      if (action === 'checkin') return api.post(`/guests/${id}/checkin`);
      if (action === 'undo') return api.delete(`/guests/${id}/checkin`);
      if (action === 'send') return api.post(`/guests/${id}/send-ticket`);
      if (action === 'regenerate') return api.post(`/guests/${id}/regenerate`);
      return api.delete(`/guests/${id}`);
    },
    onSuccess: (_r, action) => {
      const messages = {
        checkin: t('Checked in'),
        undo: t('Check-in undone'),
        send: t('Ticket email queued'),
        regenerate: t('New ticket code issued. Send the new ticket to the guest.'),
        delete: t('Guest deleted'),
      };
      toast.success(messages[action]);
      refresh();
      setConfirm(null);
      if (action === 'delete') onClose();
    },
    onError: err => toast.error(errorMessage(err)),
  });

  if (editing && g) return <GuestFormDialog fields={fields} guest={g} onClose={() => setEditing(false)} />;

  const hasSensitive = fields.some(f => f.sensitive);
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        wide
        title={g ? `${g.firstName} ${g.lastName}` : t('Guest')}
        description={g?.email}
        footer={
          g && (
            <>
              {admin && (
                <Button variant="ghost" className="mr-auto text-danger-strong" icon={<Trash2 className="size-4" />} onClick={() => setConfirm('delete')}>
                  {t('Delete')}
                </Button>
              )}
              {g.checkedInAt ? (
                admin && (
                  <Button variant="secondary" icon={<RotateCcw className="size-4" />} loading={act.isPending && act.variables === 'undo'} onClick={() => act.mutate('undo')}>
                    {t('Undo check-in')}
                  </Button>
                )
              ) : (
                <Button icon={<UserCheck className="size-4" />} loading={act.isPending && act.variables === 'checkin'} onClick={() => act.mutate('checkin')}>
                  {t('Check in')}
                </Button>
              )}
            </>
          )
        }
      >
        {isLoading || !g ? (
          <LoadingBlock />
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <InfoTile label={t('Check-in')}>
                {g.checkedInAt ? (
                  <>
                    <span className="text-success">{dateTime(g.checkedInAt)}</span>
                    {g.checkedInByName && <span className="block text-xs text-subtle">{t('by {name}', { name: g.checkedInByName })}</span>}
                  </>
                ) : (
                  <span className="text-muted">{t('Not arrived')}</span>
                )}
              </InfoTile>
              <InfoTile label={t('Ticket')}>
                <TicketBadge status={g.ticketStatus} />
                {g.ticketSentAt && <span className="mt-1 block text-xs text-subtle">{dateTime(g.ticketSentAt)}</span>}
              </InfoTile>
              <InfoTile label={t('Registered')}>
                {dateTime(g.createdAt)}
                <span className="block text-xs text-subtle">{{ form: t('Event page'), webhook: t('Webhook'), import: t('Import'), manual: t('Added by staff') }[g.source]}</span>
              </InfoTile>
            </div>

            <dl className="divide-y divide-line rounded-xl border border-line">
              <Row label={t('Ticket code')}>
                <span className="font-mono text-[13px] tracking-wider">{g.code.replace(/(.{4})(?=.)/g, '$1 ')}</span>
              </Row>
              {fields.map(f => (
                <Row key={f.id} label={f.label}>
                  {g.answers[f.id] ?? <span className="text-subtle">—</span>}
                </Row>
              ))}
            </dl>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={<Mail className="size-4" />} loading={act.isPending && act.variables === 'send'} onClick={() => act.mutate('send')}>
                {g.ticketStatus === 'sent' ? t('Resend ticket') : t('Send ticket')}
              </Button>
              <a href={`/t/${g.code}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium shadow-sm hover:bg-surface-2">
                <ExternalLink className="size-4" />
                {t('Open ticket')}
              </a>
              {admin && (
                <>
                  <Button variant="secondary" size="sm" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
                    {t('Edit')}
                  </Button>
                  <Button variant="secondary" size="sm" icon={<RefreshCw className="size-4" />} onClick={() => setConfirm('regenerate')}>
                    {t('New ticket code')}
                  </Button>
                  {hasSensitive && !reveal && (
                    <Button variant="ghost" size="sm" icon={<Eye className="size-4" />} onClick={() => setReveal(true)}>
                      {t('Show hidden answers')}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => act.mutate(confirm!)}
        loading={act.isPending}
        danger={confirm === 'delete'}
        title={confirm === 'delete' ? t('Delete this guest?') : t('Issue a new ticket code?')}
        description={
          confirm === 'delete'
            ? t('Their ticket stops working and their data is removed. This cannot be undone.')
            : t('The current QR code stops working immediately and scanning it shows "Replaced ticket". Use this if a ticket was shared.')
        }
        confirmLabel={confirm === 'delete' ? t('Delete') : t('Issue new code')}
        cancelLabel={t('Cancel')}
      />
    </>
  );
}

function InfoTile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-4 py-3">
      <p className="mb-1 text-xs font-medium text-subtle">{label}</p>
      <div className="text-sm font-medium">{children}</div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-2.5 text-sm sm:grid-cols-[180px_1fr] sm:gap-4">
      <dt className="text-subtle">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

// ── Add / edit ────────────────────────────────────────────────────────────────

function GuestFormDialog({ fields, guest, onClose }: { fields: FormField[]; guest?: Guest; onClose: () => void }) {
  const t = useT();
  const fieldError = useFieldError();
  const qc = useQueryClient();
  const [form, setForm] = useState({ firstName: guest?.firstName ?? '', lastName: guest?.lastName ?? '', email: guest?.email ?? '' });
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(guest?.answers ?? {}).filter(([, v]) => v !== '••••')),
  );
  const [sendTicket, setSendTicket] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () =>
      guest
        ? api.patch<Guest>(`/guests/${guest.id}`, { ...form, answers })
        : api.post<Guest>('/guests', { ...form, answers, sendTicket } satisfies ImportRow & { sendTicket: boolean }),
    onSuccess: () => {
      toast.success(guest ? t('Guest updated') : t('Guest added'));
      qc.invalidateQueries({ queryKey: ['guests'] });
      qc.invalidateQueries({ queryKey: ['guest'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      onClose();
    },
    onError: err => {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else toast.error(errorMessage(err));
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={guest ? t('Edit guest') : t('Add guest')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="guest-form" loading={save.isPending}>
            {guest ? t('Save') : t('Add guest')}
          </Button>
        </>
      }
    >
      <form id="guest-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={t('First name')} required error={fieldError(errors.firstName)}>
          {id => <Input id={id} value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} required />}
        </Field>
        <Field label={t('Last name')}>{id => <Input id={id} value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} />}</Field>
        <Field label={t('Email')} required error={fieldError(errors.email)} className="sm:col-span-2">
          {id => <Input id={id} type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required />}
        </Field>
        {fields
          .filter(f => isFieldVisible(f, answers))
          .map(f => (
            <div key={f.id} className="sm:col-span-2">
              <CustomField field={{ ...f, required: false }} value={answers[f.id] ?? ''} error={fieldError(errors[f.id])} onChange={v => setAnswers(a => ({ ...a, [f.id]: v }))} />
            </div>
          ))}
        {!guest && (
          <div className="sm:col-span-2">
            <Switch checked={sendTicket} onChange={setSendTicket} label={t('Email the ticket now')} />
          </div>
        )}
      </form>
    </Dialog>
  );
}

// ── CSV import ────────────────────────────────────────────────────────────────

function ImportDialog({ fields, onClose }: { fields: FormField[]; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [header, setHeader] = useState<string[]>([]);
  const [sendTickets, setSendTickets] = useState(false);
  const [progress, setProgress] = useState<{ done: number; result: ImportResult } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    const all = parseCsv(await file.text());
    const withHeader = hasHeader(all);
    const head = withHeader ? all[0]! : all[0]!.map((_, i) => `${t('Column')} ${i + 1}`);
    const data = withHeader ? all.slice(1) : all;
    setHeader(head);
    setRows(data);
    let guessed = guessColumns(head, fields);
    if (!withHeader) guessed = head.map((_, i) => (data[0]?.[i]?.includes('@') ? 'email' : i === 0 ? 'full' : 'skip'));
    setColumns(guessed);
  }

  const parsed: ImportRow[] = useMemo(() => {
    if (!rows) return [];
    return rows.map(r => {
      const row: ImportRow = { firstName: '', lastName: '', email: '', answers: {} };
      columns.forEach((col, i) => {
        const v = r[i] ?? '';
        if (col === 'email') row.email = v;
        else if (col === 'first') row.firstName = v;
        else if (col === 'last') row.lastName = v;
        else if (col === 'full') {
          const { first, last } = splitName(v);
          row.firstName = first;
          row.lastName = last;
        } else if (col.startsWith('field:')) row.answers[col.slice(6)] = v;
      });
      return row;
    });
  }, [rows, columns]);
  const valid = parsed.filter(r => r.firstName && /@/.test(r.email));
  const mapped = columns.includes('email') && (columns.includes('full') || columns.includes('first'));

  async function run() {
    setBusy(true);
    const result: ImportResult = { created: 0, duplicates: 0, invalid: parsed.length - valid.length };
    try {
      for (let i = 0; i < valid.length; i += 100) {
        const r = await api.post<ImportResult>('/guests/import', { rows: valid.slice(i, i + 100), sendTickets });
        result.created += r.created;
        result.duplicates += r.duplicates;
        result.invalid += r.invalid;
        setProgress({ done: Math.min(valid.length, i + 100), result: { ...result } });
      }
      toast.success(t('{n} guests imported', { n: result.created }));
      qc.invalidateQueries({ queryKey: ['guests'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const options: { value: Column; label: string }[] = [
    { value: 'skip', label: t("Don't import") },
    { value: 'full', label: t('Full name') },
    { value: 'first', label: t('First name') },
    { value: 'last', label: t('Last name') },
    { value: 'email', label: t('Email') },
    ...fields.map(f => ({ value: `field:${f.id}` as Column, label: f.label })),
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={t('Import guests')}
      description={t('Upload a CSV file. Export it from Excel or Google Sheets with "Download as CSV".')}
      footer={
        progress && !busy ? (
          <Button onClick={onClose}>{t('Done')}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button disabled={!rows || !mapped || valid.length === 0} loading={busy} onClick={run}>
              {t('Import {n} guests', { n: valid.length })}
            </Button>
          </>
        )
      }
    >
      {!rows ? (
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-6 py-12 text-center transition hover:border-brand hover:bg-brand-soft">
          <Upload className="size-6 text-subtle" />
          <span className="text-sm font-medium">{t('Choose a CSV file')}</span>
          <span className="text-xs text-subtle">{t('Needs at least a name and an email column')}</span>
          <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
      ) : progress ? (
        <div className="space-y-2 text-sm">
          <p className="font-medium">{t('Imported {done} of {total}', { done: progress.done, total: valid.length })}</p>
          <p className="text-muted">
            {t('{created} added · {duplicates} already registered · {invalid} skipped', {
              created: progress.result.created,
              duplicates: progress.result.duplicates,
              invalid: progress.result.invalid,
            })}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-medium">{t('Match columns')}</p>
            <div className="divide-y divide-line rounded-xl border border-line">
              {header.map((h, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{h}</p>
                    <p className="truncate text-xs text-subtle">{rows[0]?.[i]}</p>
                  </div>
                  <Select
                    value={columns[i]}
                    onChange={e => setColumns(c => c.map((v, j) => (j === i ? (e.target.value as Column) : v)))}
                    className={cx('h-9 w-44', columns[i] === 'skip' && 'text-subtle')}
                    aria-label={h}
                  >
                    {options.map(o => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          </div>
          <p className="text-sm text-muted">
            {t('{valid} of {total} rows are ready to import.', { valid: valid.length, total: parsed.length })}
            {!mapped && <span className="block text-danger-strong">{t('Pick which columns hold the name and the email.')}</span>}
          </p>
          <Switch checked={sendTickets} onChange={setSendTickets} label={t('Email tickets to imported guests')} description={t('Leave off to send them later from this page.')} />
        </div>
      )}
    </Dialog>
  );
}
