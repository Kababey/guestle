import { useEffect, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, CheckCircle2, Circle, ExternalLink, Mail, ScanLine, ShieldAlert, Ticket, UserPlus, Users } from 'lucide-react';
import type { EmailOverview } from '@shared/types';
import { BarChart } from '@/components/BarChart';
import { Badge, ButtonLink, Card, CardHeader, LoadingBlock, PageHeader, Progress, Stat, cx } from '@/components/ui';
import { api } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useI18n } from '@/lib/i18n';
import { usePublicEvent, useSettings, useStats } from '@/lib/queries';

export default function DashboardPage() {
  const { t, number, eventRange, dateTime, relative } = useI18n();
  const { data: stats } = useStats();
  const { data: event } = usePublicEvent();
  const { data: settings } = useSettings();
  const emails = useQuery({ queryKey: ['emails'], queryFn: () => api.get<EmailOverview>('/admin/emails') });
  useEffect(() => setTitle(t('Dashboard')), [t]);

  const regDays = useMemo(() => {
    if (!stats) return [];
    const byDay = new Map(stats.registrationsByDay.map(d => [d.day, d.count]));
    const days: { label: string; value: number; title: string }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      days.push({ label: dateTime(d, { day: 'numeric', month: 'short' }), value: byDay.get(d) ?? 0, title: dateTime(d, { weekday: 'short', day: 'numeric', month: 'short' }) });
    }
    return days;
  }, [stats, dateTime]);

  // Zero-filled 15-minute buckets from the first check-in (at least the last 3 hours) until now.
  const checkinBuckets = useMemo(() => {
    if (!stats?.checkinsByInterval.length) return [];
    const STEP = 15 * 60_000;
    const counts = new Map(stats.checkinsByInterval.map(b => [Date.parse(b.at), b.count]));
    const now = Math.floor(Date.now() / STEP) * STEP;
    const start = Math.max(Math.min(Math.min(...counts.keys()), now - 3 * 3_600_000), now - 24 * 3_600_000);
    const out: { label: string; value: number }[] = [];
    for (let at = start; at <= now; at += STEP) {
      out.push({ label: dateTime(new Date(at).toISOString(), { hour: '2-digit', minute: '2-digit' }), value: counts.get(at) ?? 0 });
    }
    return out;
  }, [stats, dateTime]);

  if (!stats || !event) return <LoadingBlock />;

  const e = event.event;
  const rate = stats.guests ? Math.round((stats.checkedIn / stats.guests) * 100) : 0;
  const capacity = settings?.registration.capacity ?? 0;
  const regState = event.registration.state;

  const steps = [
    { done: Boolean(e.name && e.startsAt), label: t('Add event name, date and venue'), to: '/app/settings/event' },
    { done: (settings?.registration.fields.length ?? 0) > 0 || stats.guests > 0, label: t('Design the registration form'), to: '/app/settings/registration' },
    { done: Boolean(emails.data?.configured && emails.data.provider !== 'console'), label: t('Connect an email provider'), to: '/app/emails' },
    { done: regState === 'open' || stats.guests > 0, label: t('Open registration'), to: '/app/settings/registration' },
  ];
  const setupDone = steps.every(s => s.done);

  return (
    <>
      <PageHeader
        title={e.name || t('Dashboard')}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {e.startsAt && <span>{eventRange(e.startsAt, e.endsAt, e.timezone)}</span>}
            <Badge tone={regState === 'open' ? 'success' : regState === 'full' ? 'warning' : 'neutral'} dot>
              {{ open: t('Registration open'), closed: t('Registration closed'), full: t('Event full'), not_configured: t('Not set up') }[regState]}
            </Badge>
          </span>
        }
        actions={
          <>
            <a href="/" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-4 text-sm font-medium shadow-sm hover:bg-surface-2">
              <ExternalLink className="size-4" />
              {t('Event page')}
            </a>
            <ButtonLink to="/app/scan" icon={<ScanLine className="size-4" />}>
              {t('Start check-in')}
            </ButtonLink>
          </>
        }
      />

      {!setupDone && (
        <Card className="mb-6 border-brand-line">
          <CardHeader title={t('Get your event ready')} description={t('A few steps before guests can register.')} />
          <ol className="grid gap-2 sm:grid-cols-2">
            {steps.map(s => (
              <li key={s.label}>
                <Link
                  to={s.to}
                  className={cx('flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition', s.done ? 'border-line text-subtle' : 'border-line-strong font-medium hover:border-brand hover:bg-brand-soft')}
                >
                  {s.done ? <CheckCircle2 className="size-5 text-success" /> : <Circle className="size-5 text-subtle" />}
                  <span className={cx('flex-1', s.done && 'line-through')}>{s.label}</span>
                  {!s.done && <ArrowRight className="size-4 text-subtle" />}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          label={t('Registered')}
          icon={<Users className="size-4" />}
          value={number(stats.guests)}
          hint={capacity ? t('{n} places left', { n: number(Math.max(0, capacity - stats.guests)) }) : t('No capacity limit')}
        />
        <Stat label={t('Checked in')} icon={<Check className="size-4" />} value={number(stats.checkedIn)} hint={t('{rate}% of registered', { rate })} accent />
        <Stat
          label={t('Tickets sent')}
          icon={<Ticket className="size-4" />}
          value={number(stats.tickets.sent)}
          hint={
            stats.tickets.pending + stats.tickets.queued > 0 ? (
              <Link to="/app/guests" className="text-brand hover:underline">
                {t('{n} waiting', { n: number(stats.tickets.pending + stats.tickets.queued) })}
              </Link>
            ) : stats.tickets.failed ? (
              <span className="text-danger-strong">{t('{n} failed', { n: stats.tickets.failed })}</span>
            ) : (
              t('All delivered')
            )
          }
        />
        <Stat
          label={t('Staff requests')}
          icon={<UserPlus className="size-4" />}
          value={number(stats.pendingStaff)}
          hint={
            stats.pendingStaff > 0 ? (
              <Link to="/app/team" className="text-brand hover:underline">
                {t('Review')}
              </Link>
            ) : (
              t('None pending')
            )
          }
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title={t('Check-in progress')} description={t('{checked} of {total} guests have arrived', { checked: number(stats.checkedIn), total: number(stats.guests) })} />
          <div className="mb-6 flex items-center gap-4">
            <Progress value={rate} className="h-3 flex-1" />
            <span className="w-12 text-right text-lg font-semibold tabular-nums">{rate}%</span>
          </div>
          <p className="mb-3 text-xs font-medium text-subtle">{t('Check-ins per 15 minutes (last 24 hours)')}</p>
          <BarChart data={checkinBuckets} emptyLabel={t('No check-ins in the last 24 hours')} />
        </Card>

        <Card className="lg:col-span-2" padded={false}>
          <div className="px-5 pt-5 sm:px-6 sm:pt-6">
            <CardHeader title={t('Recent activity')} />
          </div>
          {stats.recentCheckins.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-subtle">{t('Scans will show up here.')}</p>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {stats.recentCheckins.map((r, i) => (
                <li key={i} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <ActivityIcon action={r.action} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.name || t('Unknown ticket')}</p>
                    <p className="truncate text-xs text-subtle">
                      {
                        {
                          checked_in: t('Checked in'),
                          duplicate: t('Scanned again'),
                          revoked: t('Replaced ticket'),
                          unknown: t('Invalid code'),
                          undone: t('Check-in undone'),
                        }[r.action]
                      }
                      {r.by && ` · ${r.by}`}
                    </p>
                  </div>
                  <span className="text-xs whitespace-nowrap text-subtle">{relative(r.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title={t('Registrations')} description={t('Last 14 days')} />
          <BarChart data={regDays} emptyLabel={t('No registrations yet')} />
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader
            title={t('Email delivery')}
            actions={
              <ButtonLink to="/app/emails" variant="ghost" size="sm">
                {t('Details')}
              </ButtonLink>
            }
          />
          <div className="space-y-3 text-sm">
            <EmailRow icon={<Mail className="size-4" />} label={t('Sent today')} value={number(stats.outbox.sentToday)} />
            <EmailRow icon={<ArrowRight className="size-4" />} label={t('In queue')} value={number(stats.outbox.queued)} />
            <EmailRow icon={<ShieldAlert className="size-4" />} label={t('Failed')} value={number(stats.outbox.failed)} danger={stats.outbox.failed > 0} />
            {emails.data && !emails.data.configured && <p className="text-[13px] text-danger-strong">{t('Email is not configured — tickets cannot be delivered.')}</p>}
            {emails.data?.provider === 'console' && <p className="text-[13px] text-warning">{t('Test mode: emails are only written to the Worker logs.')}</p>}
          </div>
        </Card>
      </div>
    </>
  );
}

function ActivityIcon({ action }: { action: string }) {
  const ok = action === 'checked_in';
  const warn = action === 'duplicate' || action === 'undone';
  return (
    <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-full', ok ? 'bg-success-soft text-success' : warn ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger')}>
      {ok ? <Check className="size-4" /> : <ShieldAlert className="size-4" />}
    </span>
  );
}

function EmailRow({ icon, label, value, danger }: { icon: ReactNode; label: string; value: ReactNode; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-muted">
        <span className="text-subtle">{icon}</span>
        {label}
      </span>
      <span className={cx('font-semibold tabular-nums', danger && 'text-danger-strong')}>{value}</span>
    </div>
  );
}
