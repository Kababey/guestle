import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CameraOff, Check, CircleSlash, Keyboard, RefreshCw, WifiOff, X } from 'lucide-react';
import type { ScanResult } from '@shared/types';
import { Button, Dialog, Input, cx } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { setTitle } from '@/lib/brand';
import { useI18n, useT } from '@/lib/i18n';

type Shown = ScanResult | { status: 'error'; message: string };

const DISMISS_MS: Record<Shown['status'], number> = {
  checked_in: 2200,
  already_checked_in: 4500,
  revoked: 4500,
  not_found: 3500,
  error: 4000,
};

export default function ScanPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [result, setResult] = useState<Shown | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [count, setCount] = useState(0);
  const [recent, setRecent] = useState<{ name: string; status: Shown['status']; at: number }[]>([]);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const busy = useRef(false);
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const [restartKey, setRestartKey] = useState(0);

  useEffect(() => setTitle(t('Check-in')), [t]);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const submit = useCallback(
    async (raw: string) => {
      const now = Date.now();
      // The camera reports the same code many times per second; ignore repeats.
      if (busy.current || (raw === last.current.code && now - last.current.at < 5000)) return;
      busy.current = true;
      last.current = { code: raw, at: now };
      try {
        const res = await api.post<ScanResult>('/checkin', { code: raw });
        feedback(res.status);
        setResult(res);
        if (res.status === 'checked_in') setCount(c => c + 1);
        const name = res.guest ? `${res.guest.firstName} ${res.guest.lastName}`.trim() : '—';
        setRecent(r => [{ name, status: res.status, at: now }, ...r].slice(0, 4));
        qc.invalidateQueries({ queryKey: ['guests'] });
      } catch (err) {
        feedback('error');
        const offline = err instanceof ApiError && err.code === 'offline';
        setResult({ status: 'error', message: offline ? t('No connection. The ticket was NOT checked in.') : err instanceof Error ? err.message : String(err) });
      } finally {
        busy.current = false;
      }
    },
    [qc, t],
  );

  useEffect(() => {
    if (!result) return;
    const id = setTimeout(() => setResult(null), DISMISS_MS[result.status]);
    return () => clearTimeout(id);
  }, [result]);

  return (
    <div className="fixed inset-0 bottom-[calc(57px+env(safe-area-inset-bottom))] bg-black text-white lg:bottom-0 lg:left-64">
      <Camera key={restartKey} onCode={submit} onError={setCameraError} paused={Boolean(result) || manual} />

      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div>
          <p className="text-sm font-semibold">{t('Check-in')}</p>
          <p className="text-xs text-white/70">{t('{n} checked in on this device', { n: count })}</p>
        </div>
        <button onClick={() => setManual(true)} className="inline-flex h-9 items-center gap-2 rounded-full bg-white/15 px-3.5 text-[13px] font-medium backdrop-blur-md transition hover:bg-white/25">
          <Keyboard className="size-4" />
          {t('Enter code')}
        </button>
      </div>

      {!online && (
        <div className="absolute inset-x-4 top-20 z-10 flex items-center gap-2 rounded-xl bg-warning px-4 py-3 text-sm font-medium text-black">
          <WifiOff className="size-4" />
          {t('You are offline. Scans cannot be verified until the connection returns.')}
        </div>
      )}

      {/* Viewfinder */}
      {!cameraError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative size-64 [--scan-size:256px] sm:size-72 sm:[--scan-size:288px]">
            {(['top-0 left-0 border-t-4 border-l-4 rounded-tl-3xl', 'top-0 right-0 border-t-4 border-r-4 rounded-tr-3xl', 'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-3xl', 'bottom-0 right-0 border-b-4 border-r-4 rounded-br-3xl'] as const).map(c => (
              <span key={c} className={cx('absolute size-12 border-white', c)} />
            ))}
            <span className="absolute inset-x-4 top-0 h-[3px] animate-scan rounded-full bg-brand shadow-[0_0_16px_var(--brand)]" />
          </div>
        </div>
      )}

      {cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-white/10">
            <CameraOff className="size-7" />
          </div>
          <div>
            <p className="font-semibold">{t('Camera unavailable')}</p>
            <p className="mt-1 max-w-xs text-sm text-white/70">{t('Allow camera access in your browser settings, or enter ticket codes by hand.')}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setCameraError(null); setRestartKey(k => k + 1); }} icon={<RefreshCw className="size-4" />}>
              {t('Try again')}
            </Button>
            <Button onClick={() => setManual(true)} icon={<Keyboard className="size-4" />}>
              {t('Enter code')}
            </Button>
          </div>
        </div>
      )}

      {/* Recent scans */}
      {recent.length > 0 && !result && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4 pt-10">
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-white/60 uppercase">{t('Recent')}</p>
          <ul className="space-y-1.5">
            {recent.map(r => (
              <li key={r.at} className="flex items-center gap-2.5 text-sm">
                <StatusDot status={r.status} />
                <span className="truncate">{r.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result && <ResultOverlay result={result} onClose={() => setResult(null)} />}

      <ManualEntry open={manual} onClose={() => setManual(false)} onSubmit={code => { setManual(false); last.current = { code: '', at: 0 }; void submit(code); }} />
    </div>
  );
}

function StatusDot({ status }: { status: Shown['status'] }) {
  const color = status === 'checked_in' ? 'bg-[#22c55e]' : status === 'already_checked_in' ? 'bg-[#f59e0b]' : 'bg-[#ef4444]';
  return <span className={cx('size-2 shrink-0 rounded-full', color)} />;
}

function Camera({ onCode, onError, paused }: { onCode: (code: string) => void; onError: (msg: string) => void; paused: boolean }) {
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    let scanner: import('html5-qrcode').Html5Qrcode | null = null;
    let cancelled = false;
    (async () => {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      if (cancelled) return;
      scanner = new Html5Qrcode('qr-reader', {
        verbose: false,
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        useBarCodeDetectorIfSupported: true,
      });
      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, disableFlip: true },
          text => {
            if (!pausedRef.current) onCodeRef.current(text);
          },
          () => undefined,
        );
      } catch (err) {
        if (!cancelled) onError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      if (scanner?.isScanning) scanner.stop().catch(() => undefined);
    };
  }, [onError]);

  return <div id="qr-reader" className="absolute inset-0 [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover" />;
}

function ResultOverlay({ result, onClose }: { result: Shown; onClose: () => void }) {
  const { t, relative } = useI18n();
  const guest = result.status === 'error' ? undefined : result.guest;
  const name = guest ? `${guest.firstName} ${guest.lastName}`.trim() : '';
  const details = result.status === 'checked_in' ? (guest?.details ?? []) : [];
  const config = {
    checked_in: { bg: 'bg-[#16a34a]', icon: <Check className="size-14" strokeWidth={3} />, title: t('Welcome!') },
    already_checked_in: { bg: 'bg-[#d97706]', icon: <AlertTriangle className="size-14" />, title: t('Already checked in') },
    revoked: { bg: 'bg-[#dc2626]', icon: <CircleSlash className="size-14" />, title: t('Replaced ticket') },
    not_found: { bg: 'bg-[#dc2626]', icon: <X className="size-14" strokeWidth={3} />, title: t('Invalid ticket') },
    error: { bg: 'bg-[#52525b]', icon: <WifiOff className="size-14" />, title: t('Could not verify') },
  }[result.status];

  return (
    <button onClick={onClose} className={cx('absolute inset-0 z-20 flex animate-fade flex-col items-center justify-center gap-4 p-8 text-center text-white', config.bg)}>
      <div className="flex size-24 animate-pop items-center justify-center rounded-full bg-white/20">{config.icon}</div>
      <p className="text-2xl font-bold tracking-tight">{config.title}</p>
      {name && <p className="text-3xl leading-tight font-semibold text-balance">{name}</p>}
      {details.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {details.map(d => (
            <span key={d.label} className="rounded-full bg-white/20 px-3 py-1 text-sm">
              {d.value}
            </span>
          ))}
        </div>
      )}
      {result.status === 'already_checked_in' && (
        <p className="rounded-xl bg-black/20 px-4 py-2.5 text-sm">
          {result.checkedInByName
            ? t('Checked in {time} by {name}', { time: relative(result.checkedInAt!), name: result.checkedInByName })
            : t('Checked in {time}', { time: relative(result.checkedInAt!) })}
        </p>
      )}
      {result.status === 'revoked' && <p className="max-w-xs text-base opacity-90">{t('This QR code was replaced by a newer ticket. Ask the guest for their latest email.')}</p>}
      {result.status === 'not_found' && <p className="max-w-xs text-base opacity-90">{t('This code does not match any registration.')}</p>}
      {result.status === 'error' && <p className="max-w-xs text-base opacity-90">{result.message}</p>}
      <p className="absolute bottom-6 text-xs opacity-70">{t('Tap to continue')}</p>
    </button>
  );
}

function ManualEntry({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (code: string) => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.trim()) onSubmit(code.trim());
    setCode('');
  }
  return (
    <Dialog open={open} onClose={onClose} title={t('Enter ticket code')} description={t('The 20-character code printed under the QR code.')}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Input data-autofocus value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="ABCD EFGH JKMN PQRS TVWX" className="h-12 font-mono text-base tracking-wider" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        <Button type="submit" size="lg" disabled={code.replace(/[\s-]/g, '').length < 20}>
          {t('Check in')}
        </Button>
      </form>
    </Dialog>
  );
}

// ── Feedback: vibration + short tones (works without any audio files) ─────────

let audio: AudioContext | null = null;
function feedback(status: Shown['status']) {
  try {
    navigator.vibrate?.(status === 'checked_in' ? 80 : [120, 80, 120]);
    audio ??= new AudioContext();
    const tones = status === 'checked_in' ? [880, 1320] : [330, 220];
    tones.forEach((freq, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.frequency.value = freq;
      osc.type = 'sine';
      const start = audio!.currentTime + i * 0.12;
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      osc.connect(gain).connect(audio!.destination);
      osc.start(start);
      osc.stop(start + 0.12);
    });
  } catch {
    /* sound and vibration are optional */
  }
}
