import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Play, RotateCcw, Send } from 'lucide-react';
import { toast } from 'sonner';
import type { EmailOverview } from '@shared/types';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Stat } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useI18n } from '@/lib/i18n';

const PROVIDERS: Record<string, string> = { brevo: 'Brevo', resend: 'Resend', cloudflare: 'Cloudflare Email Service', console: 'Console (test mode)' };

export default function EmailsPage() {
  const { t, number, dateTime } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['emails'], queryFn: () => api.get<EmailOverview>('/admin/emails'), refetchInterval: 10_000 });
  useEffect(() => setTitle(t('Emails')), [t]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['emails'] });
    qc.invalidateQueries({ queryKey: ['stats'] });
    qc.invalidateQueries({ queryKey: ['guests'] });
  };

  const test = useMutation({
    mutationFn: () => api.post<{ to: string }>('/admin/emails/test'),
    onSuccess: r => toast.success(t('Test email sent to {email}', { email: r.to })),
    onError: err => toast.error(errorMessage(err)),
  });
  const processNow = useMutation({
    mutationFn: () => api.post<{ sent: number; failed: number; retrying: number }>('/admin/emails/process'),
    onSuccess: r => {
      toast.success(t('{sent} sent, {failed} failed', { sent: r.sent, failed: r.failed }));
      refresh();
    },
    onError: err => toast.error(errorMessage(err)),
  });
  const retry = useMutation({
    mutationFn: () => api.post<{ queued: number }>('/admin/emails/retry'),
    onSuccess: r => {
      toast.success(t('{n} emails queued again', { n: r.queued }));
      refresh();
    },
    onError: err => toast.error(errorMessage(err)),
  });

  if (isLoading || !data) return <LoadingBlock />;

  return (
    <>
      <PageHeader
        title={t('Emails')}
        description={t('Tickets and certificates are queued and sent in small batches every minute.')}
        actions={
          <Button variant="secondary" icon={<Send className="size-4" />} loading={test.isPending} onClick={() => test.mutate()} disabled={!data.configured}>
            {t('Send test email')}
          </Button>
        }
      />

      {!data.configured && (
        <div className="mb-6">
          <Alert tone="danger" icon={<AlertTriangle className="size-4" />} title={t('Email is not configured')}>
            {t('Set EMAIL_PROVIDER, EMAIL_FROM and EMAIL_API_KEY for your Worker, then redeploy. See docs/email.md.')}
          </Alert>
        </div>
      )}
      {data.provider === 'console' && (
        <div className="mb-6">
          <Alert tone="warning" icon={<AlertTriangle className="size-4" />} title={t('Test mode')}>
            {t('EMAIL_PROVIDER is "console": emails are written to the Worker logs instead of being delivered. Brevo (300/day) and Resend (100/day) both have free plans.')}
          </Alert>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label={t('Provider')} value={<span className="text-lg">{PROVIDERS[data.provider] ?? data.provider}</span>} hint={data.from || t('No sender address')} />
        <Stat label={t('Sent today')} value={number(data.sentToday)} hint={data.dailyLimit ? t('Daily limit {n}', { n: number(data.dailyLimit) }) : t('No daily limit set')} />
        <Stat label={t('In queue')} value={number(data.queued)} hint={data.queued ? t('Sending automatically') : t('Nothing waiting')} accent={data.queued > 0} />
        <Stat label={t('Failed')} value={number(data.failed)} hint={data.failed ? t('Check the errors below') : t('No failures')} />
      </div>

      <Card className="mt-6" padded={false}>
        <div className="px-5 pt-5 sm:px-6 sm:pt-6">
          <CardHeader
            title={t('Latest emails')}
            actions={
              <>
                {data.failed > 0 && (
                  <Button variant="secondary" size="sm" icon={<RotateCcw className="size-4" />} loading={retry.isPending} onClick={() => retry.mutate()}>
                    {t('Retry failed')}
                  </Button>
                )}
                {data.queued > 0 && (
                  <Button size="sm" icon={<Play className="size-4" />} loading={processNow.isPending} onClick={() => processNow.mutate()}>
                    {t('Send next batch now')}
                  </Button>
                )}
              </>
            }
          />
        </div>
        {data.recent.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="size-6" />} title={t('No emails yet')} description={t('Ticket and certificate emails will be listed here.')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-y border-line bg-surface-2/60 text-left text-xs text-subtle">
                <tr>
                  <th className="px-5 py-2.5 font-medium sm:px-6">{t('Recipient')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Type')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Status')}</th>
                  <th className="px-5 py-2.5 text-right font-medium sm:px-6">{t('When')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.recent.map(m => (
                  <tr key={m.id}>
                    <td className="px-5 py-3 sm:px-6">
                      <p className="font-medium">{m.toEmail}</p>
                      {m.lastError && <p className="mt-0.5 max-w-md truncate text-xs text-danger-strong" title={m.lastError}>{m.lastError}</p>}
                    </td>
                    <td className="px-3 py-3 text-muted">{m.kind === 'ticket' ? t('Ticket') : t('Certificate')}</td>
                    <td className="px-3 py-3">
                      <Badge tone={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : 'info'} dot>
                        {{ queued: t('Queued'), sending: t('Sending'), sent: t('Sent'), failed: t('Failed') }[m.status]}
                      </Badge>
                      {m.attempts > 1 && <span className="ml-2 text-xs text-subtle">×{m.attempts}</span>}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap text-muted sm:px-6">{dateTime(m.sentAt ?? m.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
