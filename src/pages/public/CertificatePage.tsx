import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Download, FileText } from 'lucide-react';
import type { PublicCertificate } from '@shared/types';
import { Button, Card, LoadingBlock } from '@/components/ui';
import { api } from '@/lib/api';
import { applyBrand, setTitle } from '@/lib/brand';
import { downloadPdf, downloadPng, renderCertificate } from '@/lib/certificate';
import { useI18n } from '@/lib/i18n';
import { NotFound } from './NotFound';

export default function CertificatePage() {
  const { id = '' } = useParams();
  const { t, eventDate, dateTime } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ['certificate', id],
    queryFn: () => api.get<PublicCertificate>(`/public/certificates/${id}`),
  });

  useEffect(() => {
    if (!data || !canvas.current) return;
    applyBrand(data.primaryColor);
    setTitle(t('Certificate'), data.fullName);
    setReady(false);
    renderCertificate(canvas.current, {
      fullName: data.fullName,
      eventName: data.eventName,
      eventDate: data.eventDate ? eventDate(data.eventDate, data.timezone, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
      organizer: data.organizer,
      verifyUrl: `${location.host}/c/${data.id}`,
      locale: data.locale,
      brand: data.primaryColor,
      template: data.template,
    }).then(() => setReady(true));
  }, [data, eventDate, t]);

  if (isLoading) return <LoadingBlock />;
  if (error || !data) return <NotFound title={t('Certificate not found')} />;

  const file = `${t('Certificate')} - ${data.fullName}`.replace(/[\\/:*?"<>|]/g, '');

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 py-8 sm:py-12">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-brand">{data.eventName}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{data.fullName}</h1>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            icon={<FileText className="size-4" />}
            disabled={!ready}
            loading={busy === 'pdf'}
            onClick={async () => {
              setBusy('pdf');
              await downloadPdf(canvas.current!, file).finally(() => setBusy(null));
            }}
          >
            PDF
          </Button>
          <Button
            icon={<Download className="size-4" />}
            disabled={!ready}
            loading={busy === 'png'}
            onClick={async () => {
              setBusy('png');
              await downloadPng(canvas.current!, file).finally(() => setBusy(null));
            }}
          >
            {t('Download')}
          </Button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-md">
        {!ready && (
          <div className="absolute inset-0 grid place-items-center">
            <LoadingBlock />
          </div>
        )}
        <canvas ref={canvas} className="block h-auto w-full" aria-label={t('Certificate of Attendance')} />
      </div>

      <Card className="mt-6 flex items-start gap-3">
        <BadgeCheck className="mt-0.5 size-5 shrink-0 text-success" />
        <div className="text-sm">
          <p className="font-medium">{t('Verified certificate')}</p>
          <p className="mt-0.5 text-muted">
            {t('Issued to {name} for {event} on {date}. ID {id}.', {
              name: data.fullName,
              event: data.eventName,
              date: dateTime(data.issuedAt, { day: 'numeric', month: 'long', year: 'numeric' }),
              id: data.id,
            })}
          </p>
        </div>
      </Card>
    </div>
  );
}
