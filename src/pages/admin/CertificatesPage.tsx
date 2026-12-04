import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, ExternalLink, ImagePlus, Mail, MousePointerClick, Plus, Send, Trash2, Upload, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import type { Settings } from '@shared/settings';
import type { Certificate, Page } from '@shared/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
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
  Textarea,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { renderCertificate } from '@/lib/certificate';
import { guessColumns, hasHeader, parseCsv, splitName } from '@/lib/csv';
import { useI18n, useT } from '@/lib/i18n';
import { prepareImage } from '@/lib/images';
import { usePublicEvent, useSettings, useStats } from '@/lib/queries';

export default function CertificatesPage() {
  const t = useT();
  const [tab, setTab] = useState<'recipients' | 'design'>('recipients');
  useEffect(() => setTitle(t('Certificates')), [t]);
  return (
    <>
      <PageHeader
        title={t('Certificates')}
        description={t('Certificates of attendance that recipients view, verify and download from a personal link.')}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'recipients', label: t('Recipients') },
              { value: 'design', label: t('Design') },
            ]}
          />
        }
      />
      {tab === 'recipients' ? <Recipients /> : <Designer />}
    </>
  );
}

function Recipients() {
  const { t, number, dateTime } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = useState<'' | 'pending' | 'sent' | 'failed'>('');
  const [adding, setAdding] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [removing, setRemoving] = useState<Certificate | null>(null);
  const { data: stats } = useStats();
  const list = useQuery({
    queryKey: ['certificates', status],
    queryFn: () => api.get<Page<Certificate>>(`/admin/certificates?pageSize=100${status ? `&status=${status}` : ''}`),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['certificates'] });
    qc.invalidateQueries({ queryKey: ['stats'] });
  };

  const issue = useMutation({
    mutationFn: () => api.post<{ issued: number }>('/admin/certificates/issue'),
    onSuccess: r => {
      toast.success(r.issued ? t('{n} certificates issued', { n: r.issued }) : t('Every checked-in guest already has a certificate'));
      refresh();
    },
    onError: err => toast.error(errorMessage(err)),
  });
  const send = useMutation({
    mutationFn: (body: { scope?: 'pending' | 'failed'; ids?: string[] }) => api.post<{ queued: number }>('/admin/certificates/send', body),
    onSuccess: r => {
      toast.success(t('{n} emails queued', { n: r.queued }));
      setConfirmSend(false);
      refresh();
    },
    onError: err => toast.error(errorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/certificates/${id}`),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
  });

  const c = stats?.certificates;
  const notIssued = stats ? Math.max(0, stats.checkedIn - (c?.total ?? 0)) : 0;

  return (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Card className="flex flex-col justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t('Checked-in guests')}</p>
            <p className="mt-1 text-[13px] text-muted">{notIssued ? t('{n} without a certificate yet', { n: number(notIssued) }) : t('All have certificates')}</p>
          </div>
          <Button variant="secondary" icon={<UserCheck className="size-4" />} onClick={() => issue.mutate()} loading={issue.isPending} disabled={!notIssued}>
            {t('Issue certificates')}
          </Button>
        </Card>
        <Card className="flex flex-col justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t('Other people')}</p>
            <p className="mt-1 text-[13px] text-muted">{t('Speakers, volunteers or a list from a spreadsheet.')}</p>
          </div>
          <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
            {t('Add people')}
          </Button>
        </Card>
        <Card className="flex flex-col justify-between gap-4 border-brand-line bg-brand-soft">
          <div>
            <p className="text-sm font-medium">{t('Ready to send')}</p>
            <p className="mt-1 text-[13px] text-muted">
              {t('{n} not emailed yet', { n: number(c?.pending ?? 0) })}
              {c?.sent ? ` · ${t('{n} sent', { n: number(c.sent) })}` : ''}
            </p>
          </div>
          <Button icon={<Send className="size-4" />} onClick={() => setConfirmSend(true)} disabled={!c?.pending}>
            {t('Email certificates')}
          </Button>
        </Card>
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-4 sm:px-6">
          <h2 className="text-[15px] font-semibold">{t('Issued certificates')}</h2>
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: t('All') },
              { value: 'pending', label: t('Not sent') },
              { value: 'sent', label: t('Sent') },
              { value: 'failed', label: t('Failed') },
            ]}
          />
        </div>
        {list.isLoading ? (
          <LoadingBlock />
        ) : !list.data?.items.length ? (
          <EmptyState icon={<Award className="size-6" />} title={t('No certificates yet')} description={t('Issue certificates to checked-in guests after the event, or add people by hand.')} />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {list.data.items.map(cert => (
              <li key={cert.id} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{cert.fullName}</p>
                  <p className="truncate text-[13px] text-subtle">
                    {cert.email}
                    {cert.sentAt && ` · ${dateTime(cert.sentAt)}`}
                  </p>
                </div>
                <Badge tone={cert.status === 'sent' ? 'success' : cert.status === 'failed' ? 'danger' : cert.status === 'queued' ? 'info' : 'neutral'} dot>
                  {{ pending: t('Not sent'), queued: t('Sending'), sent: t('Sent'), failed: t('Failed') }[cert.status]}
                </Badge>
                <div className="flex">
                  <a href={`/c/${cert.id}`} target="_blank" rel="noreferrer" className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('Open')}>
                    <ExternalLink className="size-4" />
                  </a>
                  <button onClick={() => send.mutate({ ids: [cert.id] })} className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('Send')}>
                    <Mail className="size-4" />
                  </button>
                  <button onClick={() => setRemoving(cert)} className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-danger-strong" aria-label={t('Delete')}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {adding && <AddPeopleDialog onClose={() => setAdding(false)} onDone={refresh} />}
      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => send.mutate({ scope: 'pending' })}
        loading={send.isPending}
        title={t('Email {n} certificates?', { n: c?.pending ?? 0 })}
        description={t('Each recipient gets a link to view and download their certificate.')}
        confirmLabel={t('Send')}
        cancelLabel={t('Cancel')}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => remove.mutate(removing!.id)}
        danger
        title={t('Delete this certificate?')}
        description={t('Its link stops working.')}
        confirmLabel={t('Delete')}
        cancelLabel={t('Cancel')}
      />
    </>
  );
}

function AddPeopleDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [send, setSend] = useState(true);
  const people = parsePeople(text);
  const save = useMutation({
    mutationFn: () => api.post<{ created: number; skipped: number }>('/admin/certificates', { people, send }),
    onSuccess: r => {
      toast.success(t('{n} certificates created', { n: r.created }));
      onDone();
      onClose();
    },
    onError: err => toast.error(errorMessage(err)),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={t('Add people')}
      description={t('One person per line as "Name, email" — or upload a CSV with name and email columns.')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={people.length === 0}>
            {t('Create {n} certificates', { n: people.length })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Textarea value={text} onChange={e => setText(e.target.value)} rows={8} placeholder={'Ada Lovelace, ada@example.org\nAlan Turing, alan@example.org'} className="font-mono text-[13px]" />
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-brand">
          <Upload className="size-4" />
          {t('Upload CSV')}
          <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={async e => e.target.files?.[0] && setText(csvToLines(await e.target.files[0].text()))} />
        </label>
        <Switch checked={send} onChange={setSend} label={t('Email them right away')} />
      </div>
    </Dialog>
  );
}

function csvToLines(csv: string): string {
  const rows = parseCsv(csv);
  if (!rows.length) return '';
  const header = hasHeader(rows);
  const cols = header ? guessColumns(rows[0]!, []) : [];
  const data = header ? rows.slice(1) : rows;
  return data
    .map(r => {
      const email = r[cols.indexOf('email')] ?? r.find(c => c.includes('@')) ?? '';
      const full = cols.includes('full')
        ? r[cols.indexOf('full')]
        : cols.includes('first')
          ? `${r[cols.indexOf('first')] ?? ''} ${r[cols.indexOf('last')] ?? ''}`.trim()
          : r.find(c => !c.includes('@'));
      return `${full ?? ''}, ${email}`;
    })
    .join('\n');
}

function parsePeople(text: string) {
  return text
    .split('\n')
    .map(line => {
      const email = line.match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/)?.[0] ?? '';
      const name = line.replace(email, '').replace(/[,;<>\t]/g, ' ').replace(/\s+/g, ' ').trim();
      const { first, last } = splitName(name);
      return { fullName: `${first} ${last}`.trim(), email };
    })
    .filter(p => p.fullName && p.email);
}

// ── Designer ──────────────────────────────────────────────────────────────────

function Designer() {
  const { t, eventDate } = useI18n();
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const { data: event } = usePublicEvent();
  const [draft, setDraft] = useState<Settings['certificates'] | null>(null);
  const [uploading, setUploading] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (settings && !draft) setDraft(settings.certificates);
  }, [settings, draft]);

  const d = draft;
  useEffect(() => {
    if (!d || !canvas.current || !settings) return;
    const e = settings.event;
    void renderCertificate(canvas.current, {
      fullName: 'Ada Lovelace',
      eventName: e.name || t('Your event'),
      eventDate: e.startsAt ? eventDate(e.startsAt, e.timezone, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
      organizer: e.organizer,
      verifyUrl: `${location.host}/c/…`,
      locale: settings.branding.locale,
      brand: settings.branding.primaryColor,
      template: { ...d, imageUrl: d.templateVersion ? `/api/public/assets/certificate?v=${d.templateVersion}` : null },
    });
  }, [d, settings, eventDate, t]);

  const save = useMutation({
    mutationFn: () => api.put<Settings>('/admin/settings', { ...settings!, certificates: draft! }),
    onSuccess: s => {
      qc.setQueryData(['settings'], s);
      toast.success(t('Saved'));
    },
    onError: err => toast.error(errorMessage(err)),
  });

  async function upload(file: File) {
    setUploading(true);
    try {
      const blob = await prepareImage(file, { maxWidth: 3508 });
      const s = await api.put<Settings>('/admin/assets/certificate', blob, { headers: { 'content-type': blob.type } });
      qc.setQueryData(['settings'], s);
      setDraft(prev => ({ ...(prev ?? s.certificates), templateVersion: s.certificates.templateVersion }));
      toast.success(t('Background uploaded. Click on the preview to place the name.'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }
  async function removeTemplate() {
    const s = await api.delete<Settings>('/admin/assets/certificate');
    qc.setQueryData(['settings'], s);
    setDraft(prev => prev && { ...prev, templateVersion: '' });
  }

  if (!d || !settings || !event) return <LoadingBlock />;
  const set = (patch: Partial<Settings['certificates']>) => setDraft({ ...d, ...patch });
  const dirty = JSON.stringify(d) !== JSON.stringify(settings.certificates);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card padded={false} className="overflow-hidden">
        <div className="relative bg-surface-2 p-3 sm:p-5">
          <canvas
            ref={canvas}
            className={`block h-auto w-full rounded-lg bg-white shadow-md ${d.templateVersion ? 'cursor-crosshair' : ''}`}
            onClick={e => {
              if (!d.templateVersion) return;
              const r = e.currentTarget.getBoundingClientRect();
              set({ nameX: round((e.clientX - r.left) / r.width), nameY: round((e.clientY - r.top) / r.height) });
            }}
          />
        </div>
        <p className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px] text-subtle">
          <MousePointerClick className="size-4" />
          {d.templateVersion ? t('Click anywhere on the preview to move the name.') : t('Built-in design. Upload your own background to customise it.')}
        </p>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader title={t('Background')} description={t('PNG or JPEG, ideally A4 (3508 × 2480 px). Large images are compressed automatically.')} />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-4 text-sm font-medium shadow-sm hover:bg-surface-2">
              <ImagePlus className="size-4" />
              {uploading ? t('Uploading…') : d.templateVersion ? t('Replace') : t('Upload background')}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {d.templateVersion && (
              <Button variant="ghost" onClick={removeTemplate}>
                {t('Use built-in design')}
              </Button>
            )}
          </div>
          {!d.templateVersion && (
            <Field label={t('Title')} className="mt-4">
              {id => <Input id={id} value={d.title} placeholder={t('Certificate of Attendance')} onChange={e => set({ title: e.target.value })} />}
            </Field>
          )}
        </Card>

        <Card>
          <CardHeader title={t('Name')} />
          <div className="space-y-4">
            <Field label={t('Font')}>
              {id => (
                <Select id={id} value={d.font} onChange={e => set({ font: e.target.value as typeof d.font })}>
                  <option value="serif">Playfair Display</option>
                  <option value="sans">Inter</option>
                  <option value="script">Great Vibes</option>
                </Select>
              )}
            </Field>
            {d.templateVersion && (
              <Field label={t('Size')}>
                {id => <input id={id} type="range" min={0.015} max={0.12} step={0.001} value={d.nameSize} onChange={e => set({ nameSize: Number(e.target.value) })} className="w-full accent-[var(--brand)]" />}
              </Field>
            )}
            <Field label={t('Colour')}>
              {id => (
                <div className="flex gap-2">
                  <input id={id} type="color" value={d.nameColor} onChange={e => set({ nameColor: e.target.value })} className="h-10 w-12 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" />
                  <Input value={d.nameColor} onChange={e => set({ nameColor: e.target.value })} className="font-mono" />
                </div>
              )}
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader
            title={t('Email')}
            actions={
              <a href="/api/admin/emails/preview/certificate" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg">
                <ExternalLink className="size-4" /> {t('Preview')}
              </a>
            }
          />
          <div className="space-y-4">
            <Field label={t('Subject')}>
              {id => <Input id={id} value={d.emailSubject} placeholder={t('Your certificate for {event}', { event: settings.event.name })} onChange={e => set({ emailSubject: e.target.value })} />}
            </Field>
            <Field label={t('Message')}>
              {id => (
                <Textarea
                  id={id}
                  rows={3}
                  value={d.emailIntro}
                  placeholder={t('Thank you for attending {event}. Your certificate of attendance is ready to view and download.', { event: settings.event.name })}
                  onChange={e => set({ emailIntro: e.target.value })}
                />
              )}
            </Field>
          </div>
        </Card>

        <div className="sticky bottom-20 flex justify-end lg:bottom-4">
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty} className="shadow-md">
            {t('Save design')}
          </Button>
        </div>
      </div>
    </div>
  );
}

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
