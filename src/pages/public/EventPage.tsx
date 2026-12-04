import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, CalendarDays, Clock, Lock, MapPin, Settings2, Users } from 'lucide-react';
import type { PublicEvent } from '@shared/types';
import { BrandMark } from '@/components/layout/BrandMark';
import { RegistrationForm } from '@/components/RegistrationForm';
import { Alert, ButtonLink, Card, LoadingBlock } from '@/components/ui';
import { PROJECT_URL, setTitle } from '@/lib/brand';
import { useI18n } from '@/lib/i18n';
import { usePublicEvent } from '@/lib/queries';

export function EventPage() {
  const { data, isLoading, error } = usePublicEvent();
  const { t } = useI18n();
  useEffect(() => setTitle(data?.event.name), [data?.event.name]);

  if (isLoading) return <LoadingBlock />;
  if (error || !data) {
    return (
      <Centered>
        <Alert tone="danger" title={t('Could not load this page')}>
          {error instanceof Error ? error.message : ''}
        </Alert>
      </Centered>
    );
  }
  if (!data.configured) return <Welcome />;
  return <Landing event={data} />;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-4">{children}</div>;
}

function Welcome() {
  const { t } = useI18n();
  return (
    <Centered>
      <Card className="w-full max-w-md text-center">
        <div className="mx-auto mb-5 w-fit">
          <BrandMark size={48} />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">{t('Guestle is ready')}</h1>
        <p className="mt-2 text-sm text-muted">
          {t('Sign in with an owner account to name your event, design the registration form and open registration.')}
        </p>
        <ButtonLink to="/login?next=/app/settings" className="mt-6 w-full" icon={<Settings2 className="size-4" />}>
          {t('Set up your event')}
        </ButtonLink>
      </Card>
    </Centered>
  );
}

function Landing({ event }: { event: PublicEvent }) {
  const { t, eventRange, eventDate } = useI18n();
  const e = event.event;
  const when = eventRange(e.startsAt, e.endsAt, e.timezone);
  const state = event.registration.state;

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          {event.logoUrl ? <img src={event.logoUrl} alt={e.organizer || e.name} className="h-9 w-auto max-w-40 object-contain" /> : <BrandMark size={32} />}
          {!event.logoUrl && <span className="truncate text-sm font-semibold">{e.organizer || e.name}</span>}
        </div>
        <Link to="/login" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg">
          <Lock className="size-3.5" />
          {t('Staff')}
        </Link>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-y border-line bg-surface">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{ background: 'radial-gradient(60% 80% at 85% 0%, var(--brand-soft), transparent 70%), radial-gradient(40% 60% at 0% 100%, var(--brand-soft), transparent 70%)' }}
        />
        <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
          {e.organizer && <p className="text-sm font-medium text-brand">{e.organizer}</p>}
          <h1 className="mt-2 max-w-3xl text-[34px] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">{e.name}</h1>
          {e.tagline && <p className="mt-4 max-w-2xl text-lg text-pretty text-muted">{e.tagline}</p>}
          <div className="mt-7 flex flex-wrap gap-2.5">
            {when && <Chip icon={<CalendarDays className="size-4" />}>{when}</Chip>}
            {e.venueName && (
              <Chip icon={<MapPin className="size-4" />} href={e.mapUrl || undefined}>
                {e.venueName}
              </Chip>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
        {/* Registration (first on mobile) */}
        <aside className="lg:order-2">
          <div className="lg:sticky lg:top-6">
            <Card className="shadow-md">
              <h2 className="text-lg font-semibold tracking-tight">{t('Register')}</h2>
              {state === 'open' && (
                <>
                  <p className="mt-1 mb-5 text-sm text-muted">{t('Your QR ticket arrives by email.')}</p>
                  <RegistrationForm event={event} />
                </>
              )}
              {state === 'closed' && (
                <ClosedNote icon={<Clock className="size-5" />} title={t('Registration is closed')}>
                  {t('Registration for this event is not open right now.')}
                </ClosedNote>
              )}
              {state === 'full' && (
                <ClosedNote icon={<Users className="size-5" />} title={t('This event is full')}>
                  {t('All places have been taken. Thank you for your interest!')}
                </ClosedNote>
              )}
            </Card>
          </div>
        </aside>

        {/* Details */}
        <div className="min-w-0 space-y-10 lg:order-1">
          {e.description && (
            <Section title={t('About')}>
              <p className="text-[15px] leading-relaxed whitespace-pre-line text-muted">{e.description}</p>
            </Section>
          )}

          {e.agenda.length > 0 && (
            <Section title={t('Agenda')}>
              <ol className="relative space-y-1 border-l border-line pl-6">
                {e.agenda.map((a, i) => (
                  <li key={i} className="relative py-2">
                    <span className="absolute top-[15px] -left-[29px] size-2.5 rounded-full border-2 border-surface bg-brand ring-1 ring-brand-line" />
                    <p className="font-mono text-[13px] font-medium text-brand">{a.time}</p>
                    <p className="mt-0.5 font-medium">{a.title}</p>
                    {a.detail && <p className="mt-0.5 text-sm whitespace-pre-line text-muted">{a.detail}</p>}
                  </li>
                ))}
              </ol>
            </Section>
          )}

          {(e.venueName || e.venueAddress) && (
            <Section title={t('Venue')}>
              <Card className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <MapPin className="size-5" />
                  </div>
                  <div>
                    <p className="font-medium">{e.venueName}</p>
                    {e.venueAddress && <p className="text-sm text-muted">{e.venueAddress}</p>}
                    {e.startsAt && <p className="mt-1 text-sm text-subtle">{eventDate(e.startsAt, e.timezone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>}
                  </div>
                </div>
                {e.mapUrl && (
                  <a href={e.mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
                    {t('Open in Maps')} <ArrowUpRight className="size-4" />
                  </a>
                )}
              </Card>
            </Section>
          )}

          {e.info.map((b, i) => (
            <Section key={i} title={b.title}>
              <p className="text-[15px] leading-relaxed whitespace-pre-line text-muted">{b.body}</p>
            </Section>
          ))}

          {e.links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {e.links.map(l => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-muted transition hover:text-fg">
                  {l.label} <ArrowUpRight className="size-3.5" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-line py-8 text-center text-xs text-subtle">
        {e.contactEmail && (
          <p className="mb-2">
            {t('Questions?')}{' '}
            <a className="font-medium text-muted hover:text-fg" href={`mailto:${e.contactEmail}`}>
              {e.contactEmail}
            </a>
          </p>
        )}
        <p>
          {t('Powered by')}{' '}
          <a href={PROJECT_URL} className="font-medium text-muted hover:text-fg">
            Guestle
          </a>
        </p>
      </footer>
    </div>
  );
}

function Chip({ icon, children, href }: { icon: ReactNode; children: ReactNode; href?: string | undefined }) {
  const cls = 'inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface/80 px-3.5 py-1.5 text-sm font-medium shadow-sm backdrop-blur';
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={`${cls} hover:border-line-strong`}>
      <span className="text-brand">{icon}</span>
      {children}
    </a>
  ) : (
    <span className={cls}>
      <span className="text-brand">{icon}</span>
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 text-xs font-semibold tracking-[0.08em] text-subtle uppercase">{title}</h2>
      {children}
    </section>
  );
}

function ClosedNote({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="mt-4 rounded-xl bg-surface-2 p-5 text-center">
      <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-surface text-subtle shadow-sm">{icon}</div>
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted">{children}</p>
    </div>
  );
}
