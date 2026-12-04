import { useEffect } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, CheckCircle2, MapPin, SunMedium } from 'lucide-react';
import type { PublicTicket } from '@shared/types';
import { BrandMark } from '@/components/layout/BrandMark';
import { Badge, Button, LoadingBlock } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useI18n } from '@/lib/i18n';
import { NotFound } from './NotFound';

export default function TicketPage() {
  const { code = '' } = useParams();
  const { t, eventRange, dateTime } = useI18n();
  const { data, isLoading, error } = useQuery({
    queryKey: ['ticket', code],
    queryFn: () => api.get<PublicTicket>(`/public/tickets/${code}`),
  });
  useEffect(() => setTitle(t('Ticket'), data?.event.name), [data?.event.name, t]);

  if (isLoading) return <LoadingBlock />;
  if (error || !data) {
    const revoked = error instanceof ApiError && error.code === 'revoked';
    return (
      <NotFound
        title={revoked ? t('This ticket was replaced') : t('Ticket not found')}
        description={revoked ? t('A newer ticket was issued for this registration. Please use the most recent email.') : undefined}
      />
    );
  }

  const e = data.event;
  const name = `${data.firstName} ${data.lastName}`.trim();
  const when = eventRange(e.startsAt, e.endsAt, e.timezone);

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:py-14">
      <div className="mb-6 flex items-center gap-2.5">
        {data.logoUrl ? <img src={data.logoUrl} alt="" className="h-8 w-auto max-w-40 object-contain" /> : <BrandMark size={28} />}
      </div>

      <article className="w-full max-w-sm overflow-hidden rounded-3xl border border-line bg-surface shadow-md">
        <div className="bg-brand px-6 pt-6 pb-5 text-brand-fg">
          <p className="text-xs font-semibold tracking-[0.12em] uppercase opacity-80">{t('Ticket')}</p>
          <h1 className="mt-1 text-xl leading-snug font-semibold text-balance">{e.name}</h1>
        </div>

        <div className="px-6 pt-6 pb-5 text-center">
          <div className="mx-auto w-fit rounded-2xl bg-white p-3 ring-1 ring-line">
            <img src={`/api/qr/${data.code}.svg`} alt={t('Ticket QR code')} width={232} height={232} className="block size-[232px]" />
          </div>
          <p className="mt-4 text-lg font-semibold">{name}</p>
          <p className="mt-0.5 font-mono text-[13px] tracking-[0.12em] text-subtle">{data.code.replace(/(.{4})(?=.)/g, '$1 ')}</p>
          <div className="mt-3">
            {data.checkedInAt ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3.5" />
                {t('Checked in')} · {dateTime(data.checkedInAt)}
              </Badge>
            ) : (
              <Badge tone="brand" dot>
                {t('Valid')}
              </Badge>
            )}
          </div>
        </div>

        {/* Perforation */}
        <div className="relative h-5">
          <span className="absolute top-1/2 -left-2.5 size-5 -translate-y-1/2 rounded-full border border-line bg-bg" />
          <span className="absolute top-1/2 -right-2.5 size-5 -translate-y-1/2 rounded-full border border-line bg-bg" />
          <div className="absolute inset-x-5 top-1/2 border-t-2 border-dashed border-line" />
        </div>

        <dl className="space-y-3 px-6 pt-4 pb-6 text-sm">
          {when && (
            <div>
              <dt className="text-xs font-medium text-subtle">{t('When')}</dt>
              <dd className="mt-0.5 font-medium">{when}</dd>
            </div>
          )}
          {(e.venueName || e.venueAddress) && (
            <div>
              <dt className="text-xs font-medium text-subtle">{t('Where')}</dt>
              <dd className="mt-0.5 font-medium">{e.venueName}</dd>
              {e.venueAddress && <dd className="text-muted">{e.venueAddress}</dd>}
            </div>
          )}
        </dl>
      </article>

      <div className="mt-5 flex w-full max-w-sm flex-wrap justify-center gap-2">
        {e.startsAt && (
          <Button variant="secondary" size="sm" icon={<CalendarPlus className="size-4" />} onClick={() => downloadIcs(data, name)}>
            {t('Add to calendar')}
          </Button>
        )}
        {e.mapUrl && (
          <a href={e.mapUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium shadow-sm hover:bg-surface-2">
            <MapPin className="size-4" />
            {t('Directions')}
          </a>
        )}
      </div>
      <p className="mt-5 flex items-center gap-1.5 text-xs text-subtle">
        <SunMedium className="size-3.5" />
        {t('Turn up your screen brightness at the entrance.')}
      </p>
    </div>
  );
}

function downloadIcs(ticket: PublicTicket, name: string) {
  const e = ticket.event;
  const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = e.endsAt || new Date(Date.parse(e.startsAt) + 2 * 3_600_000).toISOString();
  const esc = (s: string) => s.replace(/[\\,;]/g, m => `\\${m}`).replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Guestle//EN',
    'BEGIN:VEVENT',
    `UID:${ticket.code}@guestle`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(e.startsAt)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(e.name)}`,
    `LOCATION:${esc([e.venueName, e.venueAddress].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${esc(`${name}\n${location.href}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'event.ics' });
  a.click();
  URL.revokeObjectURL(url);
}
