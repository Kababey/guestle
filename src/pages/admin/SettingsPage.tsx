import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Copy,
  ExternalLink,
  EyeOff,
  ImagePlus,
  Link2,
  ListChecks,
  Mail,
  Palette,
  Plug,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { LOCALES } from '@shared/i18n';
import { slugifyFieldId, type FieldType, type FormField, type Settings } from '@shared/settings';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Field,
  IconButton,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  Switch,
  Textarea,
  cx,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { applyBrand, PROJECT_URL, setTitle } from '@/lib/brand';
import { useT } from '@/lib/i18n';
import { prepareImage } from '@/lib/images';
import { useSettings } from '@/lib/queries';
import { browserTimeZone, fromLocalInput, timeZones, toLocalInput } from '@/lib/tz';

type Tab = 'event' | 'registration' | 'tickets' | 'branding' | 'integrations';
type Update = (fn: (s: Settings) => void) => void;

export default function SettingsPage() {
  const t = useT();
  const qc = useQueryClient();
  const { tab = 'event' } = useParams<{ tab: Tab }>();
  const { data: saved } = useSettings();
  const [draft, setDraft] = useState<Settings | null>(null);
  // What the draft is compared against. For a fresh install it carries the
  // browser's time zone as a suggested default without counting as an edit.
  const [base, setBase] = useState<Settings | null>(null);
  useEffect(() => setTitle(t('Settings')), [t]);
  useEffect(() => {
    if (saved && !draft) {
      const copy = structuredClone(saved);
      if (!copy.event.name && copy.event.timezone === 'UTC') copy.event.timezone = browserTimeZone();
      setDraft(copy);
      setBase(structuredClone(copy));
    }
  }, [saved, draft]);

  const dirty = useMemo(() => draft && base && JSON.stringify(draft) !== JSON.stringify(base), [draft, base]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: (s: Settings) => api.put<Settings>('/admin/settings', s),
    onSuccess: s => {
      qc.setQueryData(['settings'], s);
      setDraft(structuredClone(s));
      setBase(structuredClone(s));
      applyBrand(s.branding.primaryColor);
      qc.invalidateQueries({ queryKey: ['public-event'] });
      toast.success(t('Settings saved'));
    },
    onError: err => toast.error(errorMessage(err)),
  });

  if (!draft || !saved || !base) return <LoadingBlock />;
  const update: Update = fn =>
    setDraft(prev => {
      const next = structuredClone(prev!);
      fn(next);
      return next;
    });

  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'event', label: t('Event'), icon: <CalendarClock className="size-4" /> },
    { id: 'registration', label: t('Registration'), icon: <ListChecks className="size-4" /> },
    { id: 'tickets', label: t('Tickets & email'), icon: <Mail className="size-4" /> },
    { id: 'branding', label: t('Branding'), icon: <Palette className="size-4" /> },
    { id: 'integrations', label: t('Integrations'), icon: <Plug className="size-4" /> },
  ];

  return (
    <>
      <PageHeader title={t('Settings')} />
      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-10 lg:mx-0 lg:flex-col lg:self-start lg:px-0">
          {tabs.map(tb => (
            <NavLink
              key={tb.id}
              to={`/app/settings/${tb.id}`}
              className={() =>
                cx(
                  'flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition',
                  tab === tb.id ? 'bg-surface text-fg shadow-sm ring-1 ring-line' : 'text-muted hover:text-fg',
                )
              }
            >
              {tb.icon}
              {tb.label}
            </NavLink>
          ))}
        </nav>

        <div className="min-w-0 space-y-6 pb-16">
          {tab === 'event' && <EventSettings s={draft} update={update} />}
          {tab === 'registration' && <RegistrationSettings s={draft} update={update} />}
          {tab === 'tickets' && <TicketSettings s={draft} update={update} />}
          {tab === 'branding' && <BrandingSettings s={draft} update={update} onUploaded={s => { qc.setQueryData(['settings'], s); update(d => { d.branding.logoVersion = s.branding.logoVersion; }); qc.invalidateQueries({ queryKey: ['public-event'] }); }} />}
          {tab === 'integrations' && <IntegrationSettings s={draft} />}
        </div>
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-20 animate-fade border-t border-line bg-surface/95 backdrop-blur-md lg:bottom-0 lg:left-64">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10">
            <p className="text-sm text-muted">{t('You have unsaved changes')}</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setDraft(structuredClone(base))}>
                {t('Discard')}
              </Button>
              <Button onClick={() => save.mutate(draft)} loading={save.isPending}>
                {t('Save changes')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ── Event ─────────────────────────────────────────────────────────────────────

function EventSettings({ s, update }: { s: Settings; update: Update }) {
  const t = useT();
  const e = s.event;
  const zones = useMemo(timeZones, []);
  return (
    <>
      <Card>
        <CardHeader title={t('Basics')} description={t('Shown on the event page, tickets and emails.')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Event name')} required className="sm:col-span-2">
            {id => <Input id={id} value={e.name} placeholder={t('e.g. National Technology Summit 2026')} onChange={v => update(d => { d.event.name = v.target.value; })} />}
          </Field>
          <Field label={t('Tagline')} className="sm:col-span-2">
            {id => <Input id={id} value={e.tagline} onChange={v => update(d => { d.event.tagline = v.target.value; })} />}
          </Field>
          <Field label={t('Organiser')}>{id => <Input id={id} value={e.organizer} onChange={v => update(d => { d.event.organizer = v.target.value; })} />}</Field>
          <Field label={t('Contact email')}>{id => <Input id={id} type="email" value={e.contactEmail} onChange={v => update(d => { d.event.contactEmail = v.target.value; })} />}</Field>
          <Field label={t('Description')} className="sm:col-span-2">
            {id => <Textarea id={id} rows={5} value={e.description} onChange={v => update(d => { d.event.description = v.target.value; })} />}
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Date and place')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Time zone')} className="sm:col-span-2" hint={t('Times below are in this time zone.')}>
            {id => (
              <Select id={id} value={e.timezone} onChange={v => update(d => { d.event.timezone = v.target.value; })}>
                {zones.map(z => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('Starts')}>
            {id => <Input id={id} type="datetime-local" value={toLocalInput(e.startsAt, e.timezone)} onChange={v => update(d => { d.event.startsAt = fromLocalInput(v.target.value, d.event.timezone); })} />}
          </Field>
          <Field label={t('Ends')}>
            {id => <Input id={id} type="datetime-local" value={toLocalInput(e.endsAt, e.timezone)} onChange={v => update(d => { d.event.endsAt = fromLocalInput(v.target.value, d.event.timezone); })} />}
          </Field>
          <Field label={t('Venue')}>{id => <Input id={id} value={e.venueName} onChange={v => update(d => { d.event.venueName = v.target.value; })} />}</Field>
          <Field label={t('Map link')} hint={t('Google Maps, Apple Maps or OpenStreetMap URL')}>
            {id => <Input id={id} type="url" value={e.mapUrl} placeholder="https://maps.app.goo.gl/…" onChange={v => update(d => { d.event.mapUrl = v.target.value; })} />}
          </Field>
          <Field label={t('Address')} className="sm:col-span-2">
            {id => <Input id={id} value={e.venueAddress} onChange={v => update(d => { d.event.venueAddress = v.target.value; })} />}
          </Field>
        </div>
      </Card>

      <ListEditor
        title={t('Agenda')}
        description={t('Shown on the event page and in ticket emails.')}
        items={e.agenda}
        empty={{ time: '', title: '', detail: '' }}
        addLabel={t('Add session')}
        onChange={items => update(d => { d.event.agenda = items; })}
        render={(item, set) => (
          <div className="grid flex-1 gap-2 sm:grid-cols-[120px_1fr]">
            <Input value={item.time} placeholder="09:30" aria-label={t('Time')} onChange={v => set({ ...item, time: v.target.value })} />
            <Input value={item.title} placeholder={t('Session title')} aria-label={t('Title')} onChange={v => set({ ...item, title: v.target.value })} />
            <Textarea value={item.detail ?? ''} placeholder={t('Speakers or details (optional)')} rows={2} className="min-h-0 sm:col-span-2" onChange={v => set({ ...item, detail: v.target.value })} />
          </div>
        )}
      />

      <ListEditor
        title={t('More information')}
        description={t('Extra sections such as transport, parking or what to bring.')}
        items={e.info}
        empty={{ title: '', body: '' }}
        addLabel={t('Add section')}
        onChange={items => update(d => { d.event.info = items; })}
        render={(item, set) => (
          <div className="grid flex-1 gap-2">
            <Input value={item.title} placeholder={t('Heading')} onChange={v => set({ ...item, title: v.target.value })} />
            <Textarea value={item.body} rows={3} className="min-h-0" onChange={v => set({ ...item, body: v.target.value })} />
          </div>
        )}
      />

      <ListEditor
        title={t('Links')}
        description={t('Website and social media links.')}
        items={e.links}
        empty={{ label: '', url: '' }}
        addLabel={t('Add link')}
        onChange={items => update(d => { d.event.links = items; })}
        render={(item, set) => (
          <div className="grid flex-1 gap-2 sm:grid-cols-[160px_1fr]">
            <Input value={item.label} placeholder="Instagram" onChange={v => set({ ...item, label: v.target.value })} />
            <Input value={item.url} type="url" placeholder="https://" onChange={v => set({ ...item, url: v.target.value })} />
          </div>
        )}
      />
    </>
  );
}

function ListEditor<T>({
  title,
  description,
  items,
  empty,
  addLabel,
  onChange,
  render,
}: {
  title: string;
  description?: string;
  items: T[];
  empty: T;
  addLabel: string;
  onChange: (items: T[]) => void;
  render: (item: T, set: (item: T) => void) => ReactNode;
}) {
  const t = useT();
  const move = (i: number, dir: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
    onChange(next);
  };
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        actions={
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => onChange([...items, structuredClone(empty)])}>
            {addLabel}
          </Button>
        }
      />
      {items.length === 0 ? (
        <p className="rounded-xl bg-surface-2 px-4 py-5 text-center text-sm text-subtle">{t('Nothing here yet.')}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item, i) => (
            <li key={i} className="flex gap-2 rounded-xl border border-line p-3">
              {render(item, next => onChange(items.map((x, j) => (j === i ? next : x))))}
              <div className="flex flex-col">
                <IconButton label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)} className="size-8">
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton label={t('Move down')} disabled={i === items.length - 1} onClick={() => move(i, 1)} className="size-8">
                  <ArrowDown className="size-4" />
                </IconButton>
                <IconButton label={t('Remove')} onClick={() => onChange(items.filter((_, j) => j !== i))} className="size-8 hover:text-danger-strong">
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ── Registration ──────────────────────────────────────────────────────────────

const FIELD_TYPES: FieldType[] = ['text', 'email', 'tel', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox'];

function RegistrationSettings({ s, update }: { s: Settings; update: Update }) {
  const t = useT();
  const r = s.registration;
  const [open, setOpen] = useState<number | null>(null);
  const typeLabels: Record<FieldType, string> = {
    text: t('Short text'),
    email: t('Email'),
    tel: t('Phone'),
    number: t('Number'),
    date: t('Date'),
    textarea: t('Long text'),
    select: t('Dropdown'),
    radio: t('Multiple choice'),
    checkbox: t('Checkbox'),
  };
  const setField = (i: number, patch: Partial<FormField>) => update(d => { d.registration.fields[i] = { ...d.registration.fields[i]!, ...patch }; });
  const move = (i: number, dir: -1 | 1) =>
    update(d => {
      const f = d.registration.fields;
      [f[i], f[i + dir]] = [f[i + dir]!, f[i]!];
    });

  return (
    <>
      <Card>
        <CardHeader title={t('Registration')} />
        <div className="space-y-5">
          <Switch checked={r.open} onChange={v => update(d => { d.registration.open = v; })} label={t('Registration is open')} description={t('When off, the event page shows that registration is closed.')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('Close automatically at')} hint={t('Optional, in the event time zone')}>
              {id => <Input id={id} type="datetime-local" value={toLocalInput(r.closesAt, s.event.timezone)} onChange={v => update(d => { d.registration.closesAt = fromLocalInput(v.target.value, d.event.timezone); })} />}
            </Field>
            <Field label={t('Capacity')} hint={t('0 means unlimited')}>
              {id => <Input id={id} type="number" min={0} value={r.capacity} onChange={v => update(d => { d.registration.capacity = Math.max(0, Number(v.target.value) || 0); })} />}
            </Field>
            <Field label={t('Detect duplicates by')} hint={t('A second registration with the same value is not added again.')} className="sm:col-span-2">
              {id => (
                <Select id={id} value={r.dedupBy} onChange={v => update(d => { d.registration.dedupBy = v.target.value; })}>
                  <option value="email">{t('Email address')}</option>
                  {r.fields.map(f => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={t('Form questions')}
          description={t('First name, last name and email are always asked. Add any other questions here.')}
          actions={
            <>
              <a href="/" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg">
                <ExternalLink className="size-4" /> {t('Preview')}
              </a>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="size-4" />}
                onClick={() => {
                  update(d => {
                    const n = d.registration.fields.length + 1;
                    d.registration.fields.push({ id: `question_${n}`, label: `${t('Question')} ${n}`, type: 'text', required: false });
                  });
                  setOpen(r.fields.length);
                }}
              >
                {t('Add question')}
              </Button>
            </>
          }
        />
        <ul className="space-y-2">
          {r.fields.map((f, i) => (
            <li key={i} className={cx('rounded-xl border transition', open === i ? 'border-brand-line shadow-sm' : 'border-line')}>
              <div className="flex items-center gap-2 px-3 py-2.5">
                <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(open === i ? null : i)}>
                  <span className="truncate text-sm font-medium">{f.label}</span>
                  <span className="hidden text-xs text-subtle sm:inline">{typeLabels[f.type]}</span>
                  {f.required && <Badge tone="brand">{t('Required')}</Badge>}
                  {f.sensitive && (
                    <Badge tone="warning">
                      <EyeOff className="size-3" />
                      {t('Encrypted')}
                    </Badge>
                  )}
                  {f.showWhen?.field && <Badge>{t('Conditional')}</Badge>}
                </button>
                <IconButton label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)} className="size-8">
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton label={t('Move down')} disabled={i === r.fields.length - 1} onClick={() => move(i, 1)} className="size-8">
                  <ArrowDown className="size-4" />
                </IconButton>
                <IconButton label={t('Remove')} className="size-8 hover:text-danger-strong" onClick={() => { update(d => { d.registration.fields.splice(i, 1); }); setOpen(null); }}>
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
              {open === i && (
                <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-2">
                  <Field label={t('Question')}>
                    {id => (
                      <Input
                        id={id}
                        value={f.label}
                        onChange={v => {
                          const label = v.target.value;
                          // Keep the id in sync with the label for brand-new questions.
                          const auto = /^question_\d+$/.test(f.id) || f.id === slugifyFieldId(f.label);
                          setField(i, { label, ...(auto ? { id: slugifyFieldId(label) || f.id } : {}) });
                        }}
                      />
                    )}
                  </Field>
                  <Field label={t('Type')}>
                    {id => (
                      <Select id={id} value={f.type} onChange={v => setField(i, { type: v.target.value as FieldType })}>
                        {FIELD_TYPES.map(ft => (
                          <option key={ft} value={ft}>
                            {typeLabels[ft]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  {(f.type === 'select' || f.type === 'radio') && (
                    <Field label={t('Options')} hint={t('One per line')} className="sm:col-span-2">
                      {id => <Textarea id={id} rows={4} value={(f.options ?? []).join('\n')} onChange={v => setField(i, { options: v.target.value.split('\n') })} />}
                    </Field>
                  )}
                  <Field label={t('Placeholder')}>{id => <Input id={id} value={f.placeholder ?? ''} onChange={v => setField(i, { placeholder: v.target.value })} />}</Field>
                  <Field label={t('Help text')}>{id => <Input id={id} value={f.help ?? ''} onChange={v => setField(i, { help: v.target.value })} />}</Field>
                  <Field label={t('Only ask when')} className="sm:col-span-2">
                    {id => (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Select id={id} value={f.showWhen?.field ?? ''} onChange={v => setField(i, { showWhen: v.target.value ? { field: v.target.value, equals: f.showWhen?.equals ?? '' } : null })}>
                          <option value="">{t('Always ask')}</option>
                          {r.fields
                            .filter(o => o.id !== f.id)
                            .map(o => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                        </Select>
                        {f.showWhen?.field && (
                          <ConditionValue fields={r.fields} field={f.showWhen.field} value={f.showWhen.equals} onChange={equals => setField(i, { showWhen: { field: f.showWhen!.field, equals } })} />
                        )}
                      </div>
                    )}
                  </Field>
                  <div className="flex flex-col gap-2.5 sm:col-span-2">
                    <Checkbox checked={f.required} onChange={v => setField(i, { required: v.target.checked })} label={t('Required')} />
                    <Checkbox checked={Boolean(f.showToStaff)} disabled={f.sensitive} onChange={v => setField(i, { showToStaff: v.target.checked })} label={t('Show to check-in staff (in the guest list and after scanning)')} />
                    <Checkbox
                      checked={Boolean(f.sensitive)}
                      onChange={v => setField(i, { sensitive: v.target.checked, ...(v.target.checked ? { showToStaff: false } : {}) })}
                      label={
                        <>
                          {t('Sensitive — encrypt and hide from staff')}
                          <span className="block text-[13px] text-subtle">{t('For ID numbers and similar. Only admins can reveal or export it.')}</span>
                        </>
                      }
                    />
                  </div>
                  <Field label={t('Field ID')} hint={t('Used in exports and webhooks. Lowercase letters, digits and _.')} className="sm:col-span-2">
                    {id => <Input id={id} value={f.id} className="font-mono text-[13px]" onChange={v => setField(i, { id: v.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />}
                  </Field>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title={t('Messages')} />
        <div className="grid gap-4">
          <Field label={t('After registering')} hint={t('Leave empty for the default message.')}>
            {id => <Textarea id={id} rows={3} value={r.successMessage} onChange={v => update(d => { d.registration.successMessage = v.target.value; })} />}
          </Field>
          <Field label={t('Privacy note')} hint={t('Shown under the form, e.g. how you use personal data.')}>
            {id => <Textarea id={id} rows={3} value={r.consentText} onChange={v => update(d => { d.registration.consentText = v.target.value; })} />}
          </Field>
        </div>
      </Card>
    </>
  );
}

function ConditionValue({ fields, field, value, onChange }: { fields: FormField[]; field: string; value: string; onChange: (v: string) => void }) {
  const t = useT();
  const source = fields.find(f => f.id === field);
  if (source?.options?.length) {
    return (
      <Select value={value} onChange={e => onChange(e.target.value)} aria-label={t('equals')}>
        <option value="">{t('Choose an answer…')}</option>
        {source.options.map(o => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    );
  }
  if (source?.type === 'checkbox') {
    return (
      <Select value={value} onChange={e => onChange(e.target.value)}>
        <option value="yes">{t('is checked')}</option>
      </Select>
    );
  }
  return <Input value={value} placeholder={t('equals…')} onChange={e => onChange(e.target.value)} />;
}

// ── Tickets & email ───────────────────────────────────────────────────────────

function TicketSettings({ s, update }: { s: Settings; update: Update }) {
  const t = useT();
  const tk = s.tickets;
  return (
    <>
      <Card>
        <CardHeader title={t('When are tickets sent?')} />
        <Segmented
          value={tk.autoSend}
          onChange={v => update(d => { d.tickets.autoSend = v; })}
          options={[
            { value: 'on', label: t('Right after registering') },
            { value: 'scheduled', label: t('From a date') },
            { value: 'off', label: t('When I send them') },
          ]}
        />
        <p className="mt-3 text-sm text-muted">
          {tk.autoSend === 'on' && t('Each guest gets their QR ticket by email within a minute of registering.')}
          {tk.autoSend === 'off' && t('Registrations are collected first. Send all tickets at once from the Guests page — useful if you review registrations or announce details later.')}
          {tk.autoSend === 'scheduled' && t('Registrations before this time wait for you to send them; registrations after it get their ticket immediately.')}
        </p>
        {tk.autoSend === 'scheduled' && (
          <Field label={t('Start sending automatically at')} className="mt-4 max-w-xs">
            {id => <Input id={id} type="datetime-local" value={toLocalInput(tk.autoSendFrom, s.event.timezone)} onChange={v => update(d => { d.tickets.autoSendFrom = fromLocalInput(v.target.value, d.event.timezone); })} />}
          </Field>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t('Ticket email')}
          description={t('Agenda, venue and extra sections from the Event tab are included automatically.')}
          actions={
            <a href="/api/admin/emails/preview/ticket" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg">
              <ExternalLink className="size-4" /> {t('Preview (saved version)')}
            </a>
          }
        />
        <div className="grid gap-4">
          <Field label={t('Subject')}>
            {id => <Input id={id} value={tk.emailSubject} placeholder={t('Your ticket for {event}', { event: s.event.name || t('Your event') })} onChange={v => update(d => { d.tickets.emailSubject = v.target.value; })} />}
          </Field>
          <Field label={t('Message')}>
            {id => (
              <Textarea id={id} rows={4} value={tk.emailIntro} placeholder={t('Your registration is confirmed. Show this QR code at the entrance to check in.')} onChange={v => update(d => { d.tickets.emailIntro = v.target.value; })} />
            )}
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Sender')} description={t('The sender address itself is set with the EMAIL_FROM variable.')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Sender name')}>
            {id => <Input id={id} value={s.email.fromName} placeholder={s.event.organizer || s.event.name} onChange={v => update(d => { d.email.fromName = v.target.value; })} />}
          </Field>
          <Field label={t('Reply-to address')}>
            {id => <Input id={id} type="email" value={s.email.replyTo} placeholder={s.event.contactEmail} onChange={v => update(d => { d.email.replyTo = v.target.value; })} />}
          </Field>
        </div>
      </Card>
    </>
  );
}

// ── Branding ──────────────────────────────────────────────────────────────────

const PRESETS = ['#4f46e5', '#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#18181b'];

function BrandingSettings({ s, update, onUploaded }: { s: Settings; update: Update; onUploaded: (s: Settings) => void }) {
  const t = useT();
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    applyBrand(s.branding.primaryColor);
  }, [s.branding.primaryColor]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const blob = await prepareImage(file, { maxWidth: 800, keepTransparency: true });
      onUploaded(await api.put<Settings>('/admin/assets/logo', blob, { headers: { 'content-type': blob.type } }));
      toast.success(t('Logo uploaded'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader title={t('Brand colour')} description={t('Used for buttons, links, tickets and emails.')} />
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map(c => (
            <button
              key={c}
              aria-label={c}
              onClick={() => update(d => { d.branding.primaryColor = c; })}
              className={cx('size-9 rounded-full ring-offset-2 ring-offset-surface transition', s.branding.primaryColor === c && 'ring-2 ring-fg')}
              style={{ background: c }}
            />
          ))}
          <div className="ml-1 flex items-center gap-2">
            <input type="color" value={s.branding.primaryColor} onChange={v => update(d => { d.branding.primaryColor = v.target.value; })} className="h-9 w-11 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" aria-label={t('Custom colour')} />
            <Input value={s.branding.primaryColor} onChange={v => update(d => { d.branding.primaryColor = v.target.value; })} className="h-9 w-28 font-mono" />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-4">
          <Button size="sm">{t('Register')}</Button>
          <Badge tone="brand">{t('Ticket')}</Badge>
          <span className="text-sm font-medium text-brand">{t('Open in Maps')} →</span>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Logo')} description={t('Shown on the event page, tickets and emails. A wide PNG with a transparent background works best.')} />
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-48 items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface-2 p-3">
            {s.branding.logoVersion ? <img src={`/api/public/assets/logo?v=${s.branding.logoVersion}`} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-subtle">{t('No logo')}</span>}
          </div>
          <div className="flex gap-2">
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-4 text-sm font-medium shadow-sm hover:bg-surface-2">
              <ImagePlus className="size-4" />
              {uploading ? t('Uploading…') : t('Upload logo')}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" disabled={uploading} onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {s.branding.logoVersion && (
              <Button variant="ghost" onClick={async () => onUploaded(await api.delete<Settings>('/admin/assets/logo'))}>
                {t('Remove')}
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Language')} description={t('For the event page, emails and the staff app.')} />
        <Select value={s.branding.locale} onChange={v => update(d => { d.branding.locale = v.target.value as Settings['branding']['locale']; })} className="max-w-xs">
          {LOCALES.map(l => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </Select>
      </Card>
    </>
  );
}

// ── Integrations ──────────────────────────────────────────────────────────────

function IntegrationSettings({ s }: { s: Settings }) {
  const t = useT();
  const url = `${location.origin}/api/webhooks/registrations`;
  const example = JSON.stringify(
    Object.fromEntries([
      ['First name', 'Ada'],
      ['Last name', 'Lovelace'],
      ['Email', 'ada@example.org'],
      ...s.registration.fields.slice(0, 3).map(f => [f.label, f.options?.[0] ?? '…']),
    ]),
    null,
    2,
  );
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success(t('Copied')));
  return (
    <>
      <Card>
        <CardHeader title={t('Registration webhook')} description={t('Collect registrations with Google Forms, Tally, Typeform or Zapier instead of (or as well as) the built-in form.')} />
        <div className="space-y-4">
          <Field label={t('Endpoint')}>
            {id => (
              <div className="flex gap-2">
                <Input id={id} readOnly value={url} className="font-mono text-[13px]" />
                <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => copy(url)}>
                  {t('Copy')}
                </Button>
              </div>
            )}
          </Field>
          <Alert tone="info" icon={<Link2 className="size-4" />}>
            {t('Authenticate with the header "Authorization: Bearer <WEBHOOK_SECRET>". Keys are matched to your questions by label or field ID, so Google Forms question titles work as they are.')}
          </Alert>
          <div>
            <p className="mb-2 text-sm font-medium">{t('Example body')}</p>
            <pre className="overflow-x-auto rounded-xl bg-surface-2 p-4 font-mono text-[12.5px] leading-relaxed">{example}</pre>
          </div>
          <a href={`${PROJECT_URL}/blob/main/docs/integrations.md`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
            {t('Google Forms setup guide')} <ExternalLink className="size-3.5" />
          </a>
        </div>
      </Card>
    </>
  );
}
