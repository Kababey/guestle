import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Mail, MailCheck, TerminalSquare } from 'lucide-react';
import { BrandMark } from '@/components/layout/BrandMark';
import { Alert, Button, Card, Field, Input, LoadingBlock } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useT } from '@/lib/i18n';
import { usePublicEvent, useSession } from '@/lib/queries';

export function LoginPage() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const { data: event } = usePublicEvent();
  const next = params.get('next') || '/app';
  const token = params.get('token');
  const [verifyError, setVerifyError] = useState('');
  const verifying = useRef(false);

  useEffect(() => setTitle(t('Sign in'), event?.event.name), [event?.event.name, t]);

  // Complete an email sign-in link. Done with a POST from the page so that email
  // link scanners (which only GET) can't use up the one-time token.
  useEffect(() => {
    if (!token || verifying.current) return;
    verifying.current = true;
    api
      .post('/auth/email/verify', { token })
      .then(async () => {
        await qc.invalidateQueries({ queryKey: ['session'] });
        navigate(next, { replace: true });
      })
      .catch(err => setVerifyError(errorMessage(err)));
  }, [token, next, navigate, qc]);

  if (session.isLoading || (token && !verifyError)) return <LoadingBlock label={token ? t('Signing you in…') : undefined} />;
  if (session.data?.user) return <Navigate to={next} replace />;

  const providers = session.data?.providers ?? { google: false, email: false, dev: false };
  const errorCode = params.get('error');
  const errors: Record<string, string> = {
    oauth_state: t('Your sign-in attempt expired. Please try again.'),
    oauth_failed: t('Google sign-in failed. Please try again.'),
    oauth_cancelled: t('Sign-in was cancelled.'),
    email_unverified: t('Your Google account email is not verified.'),
  };
  const noProviders = !providers.google && !providers.email && !providers.dev;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <a href="/" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ArrowLeft className="size-4" />
          {event?.event.name || t('Event page')}
        </a>
        <Card className="shadow-md">
          <div className="mb-6 flex flex-col items-center text-center">
            {event?.logoUrl ? <img src={event.logoUrl} alt="" className="mb-4 h-10 w-auto max-w-44 object-contain" /> : <div className="mb-4"><BrandMark size={44} /></div>}
            <h1 className="text-xl font-semibold tracking-tight">{t('Staff sign in')}</h1>
            <p className="mt-1 text-sm text-muted">{t('For organisers and check-in staff.')}</p>
          </div>

          <div className="flex flex-col gap-4">
            {(errorCode || verifyError) && <Alert tone="danger">{verifyError || errors[errorCode!] || errorCode}</Alert>}
            {session.data && !session.data.ownersConfigured && (
              <Alert tone="warning" title={t('No owner configured')}>
                {t('Set the OWNER_EMAILS variable to your email address so your first sign-in gets full access.')}
              </Alert>
            )}

            {providers.google && (
              <a
                href={`/api/auth/google/start?next=${encodeURIComponent(next)}`}
                className="inline-flex h-11 items-center justify-center gap-3 rounded-[10px] border border-line-strong bg-surface text-sm font-medium shadow-sm transition hover:bg-surface-2"
              >
                <GoogleIcon />
                {t('Continue with Google')}
              </a>
            )}

            {providers.google && (providers.email || providers.dev) && (
              <div className="flex items-center gap-3 text-xs text-subtle">
                <span className="h-px flex-1 bg-line" />
                {t('or')}
                <span className="h-px flex-1 bg-line" />
              </div>
            )}

            {providers.email && <EmailLinkForm next={next} />}
            {providers.dev && <DevLoginForm next={next} />}

            {noProviders && (
              <Alert tone="warning" title={t('No sign-in method is configured')}>
                {t('Add Google OAuth credentials or configure an email provider. See the README for setup steps.')}
              </Alert>
            )}
          </div>
        </Card>
        <p className="mt-5 text-center text-xs text-subtle">{t('New accounts need approval from an administrator.')}</p>
      </div>
    </div>
  );
}

function EmailLinkForm({ next }: { next: string }) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api.post('/auth/email', { email, next });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-xl bg-success-soft p-4 text-center">
        <MailCheck className="mx-auto size-6 text-success" />
        <p className="mt-2 text-sm font-medium">{t('Check your inbox')}</p>
        <p className="mt-1 text-[13px] text-muted">{t('We sent a sign-in link to {email}. It expires in 15 minutes.', { email })}</p>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label={t('Email')} error={error}>
        {id => <Input id={id} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.org" />}
      </Field>
      <Button type="submit" variant={'secondary'} loading={loading} icon={<Mail className="size-4" />}>
        {t('Email me a sign-in link')}
      </Button>
    </form>
  );
}

function DevLoginForm({ next }: { next: string }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('owner@example.com');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/auth/dev', { email });
      await qc.invalidateQueries({ queryKey: ['session'] });
      navigate(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-dashed border-line-strong p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-subtle">
        <TerminalSquare className="size-3.5" /> {t('Local development login')}
      </p>
      <Input type="email" aria-label={t('Email')} value={email} onChange={e => setEmail(e.target.value)} />
      {error && <p className="text-[13px] text-danger-strong">{error}</p>}
      <Button type="submit" variant="ghost" size="sm" loading={loading}>
        {t('Sign in without a password')}
      </Button>
    </form>
  );
}

function GoogleIcon() {
  return (
    <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.99.66-2.25 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.11A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.11V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}
