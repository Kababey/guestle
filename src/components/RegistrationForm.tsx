import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { isFieldVisible, type FormField } from '@shared/settings';
import type { PublicEvent, RegisterRequest } from '@shared/types';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Alert, Button, Checkbox, Field, Input, Select, Textarea, cx } from './ui';

export function useFieldError() {
  const t = useT();
  return (code: string | undefined) =>
    code
      ? ({
          required: t('This field is required'),
          invalid_email: t('Enter a valid email address'),
          invalid_number: t('Enter a number'),
          invalid_option: t('Choose one of the options'),
        }[code] ?? code)
      : undefined;
}

/** Renders one custom question. Shared by the public form and the admin "add guest" dialog. */
export function CustomField({
  field,
  value,
  onChange,
  error,
}: {
  field: FormField;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
}) {
  const t = useT();
  if (field.type === 'checkbox') {
    return (
      <div>
        <Checkbox
          checked={value === 'yes'}
          onChange={e => onChange(e.target.checked ? 'yes' : '')}
          label={
            <>
              {field.label}
              {field.required && <span className="ml-0.5 text-danger-strong">*</span>}
              {field.help && <span className="mt-0.5 block text-[13px] text-subtle">{field.help}</span>}
            </>
          }
        />
        {error && <p className="mt-1 text-[13px] text-danger-strong">{error}</p>}
      </div>
    );
  }
  return (
    <Field label={field.label} required={field.required} hint={field.help} error={error}>
      {id => {
        const common = { id, 'aria-invalid': Boolean(error) || undefined, required: field.required };
        if (field.type === 'textarea') {
          return <Textarea {...common} value={value} placeholder={field.placeholder} onChange={e => onChange(e.target.value)} />;
        }
        if (field.type === 'select') {
          return (
            <Select {...common} value={value} onChange={e => onChange(e.target.value)}>
              <option value="">{field.placeholder || t('Select…')}</option>
              {field.options?.map(o => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </Select>
          );
        }
        if (field.type === 'radio') {
          return (
            <div role="radiogroup" id={id} className="grid gap-2 sm:grid-cols-2">
              {field.options?.map(o => (
                <label
                  key={o}
                  className={cx(
                    'flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm transition',
                    value === o ? 'border-brand bg-brand-soft' : 'border-line-strong hover:bg-surface-2',
                  )}
                >
                  <input type="radio" name={field.id} value={o} checked={value === o} onChange={() => onChange(o)} className="accent-[var(--brand)]" />
                  {o}
                </label>
              ))}
            </div>
          );
        }
        return (
          <Input
            {...common}
            type={field.type}
            inputMode={field.type === 'number' ? 'numeric' : field.type === 'tel' ? 'tel' : undefined}
            value={value}
            placeholder={field.placeholder}
            onChange={e => onChange(e.target.value)}
          />
        );
      }}
    </Field>
  );
}

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback'?: () => void; theme?: string }) => string;
      reset: (id?: string) => void;
    };
  }
}

function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let widget: string | undefined;
    const render = () => {
      if (ref.current && window.turnstile && !widget) {
        widget = window.turnstile.render(ref.current, { sitekey: siteKey, callback: onToken, 'expired-callback': () => onToken(''), theme: 'auto' });
      }
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }, [siteKey, onToken]);
  return <div ref={ref} className="min-h-[65px]" />;
}

export function RegistrationForm({ event }: { event: PublicEvent }) {
  const t = useT();
  const fieldError = useFieldError();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [token, setToken] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const fields = event.registration.fields.filter(f => isFieldVisible(f, answers));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setProblem('');
    setErrors({});
    try {
      const body: RegisterRequest = { ...form, answers, ...(token ? { turnstileToken: token } : {}) };
      await api.post('/public/register', body);
      setDone(form.email);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else if (err instanceof ApiError && err.code === 'captcha_failed') setProblem(t('Please complete the security check and try again.'));
      else if (err instanceof ApiError && err.code?.startsWith('registration_')) setProblem(t('Registration has just closed.'));
      else setProblem(err instanceof Error ? err.message : String(err));
      if (token) window.turnstile?.reset();
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="animate-fade py-4 text-center">
        <div className="mx-auto mb-4 flex size-14 animate-pop items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="size-7" />
        </div>
        <h3 className="text-lg font-semibold">{t("You're registered!")}</h3>
        <p className="mx-auto mt-2 max-w-xs text-sm whitespace-pre-line text-muted">
          {event.registration.successMessage || t('We will email your ticket to {email}. Bring it on your phone or printed.', { email: done })}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-5"
          onClick={() => {
            setDone(null);
            setForm({ firstName: '', lastName: '', email: '' });
            setAnswers({});
          }}
        >
          {t('Register someone else')}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('First name')} required error={fieldError(errors.firstName)}>
          {id => (
            <Input id={id} autoComplete="given-name" required value={form.firstName} aria-invalid={Boolean(errors.firstName) || undefined} onChange={e => setForm({ ...form, firstName: e.target.value })} />
          )}
        </Field>
        <Field label={t('Last name')}>
          {id => <Input id={id} autoComplete="family-name" value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} />}
        </Field>
      </div>
      <Field label={t('Email')} required error={fieldError(errors.email)} hint={t('Your ticket will be sent here.')}>
        {id => (
          <Input id={id} type="email" autoComplete="email" inputMode="email" required value={form.email} aria-invalid={Boolean(errors.email) || undefined} onChange={e => setForm({ ...form, email: e.target.value })} />
        )}
      </Field>
      {fields.map(f => (
        <CustomField key={f.id} field={f} value={answers[f.id] ?? ''} error={fieldError(errors[f.id])} onChange={v => setAnswers(a => ({ ...a, [f.id]: v }))} />
      ))}
      {event.turnstileSiteKey && <Turnstile siteKey={event.turnstileSiteKey} onToken={setToken} />}
      {problem && <Alert tone="danger">{problem}</Alert>}
      <Button type="submit" size="lg" loading={submitting} className="mt-1 w-full">
        {t('Register')}
      </Button>
      {event.registration.consentText && <p className="text-xs leading-relaxed whitespace-pre-line text-subtle">{event.registration.consentText}</p>}
    </form>
  );
}
