import { cx } from './ui';

/** Dependency-free bar chart with hover values. Bars use the brand colour. */
export function BarChart({ data, height = 140, emptyLabel }: { data: { label: string; value: number; title?: string }[]; height?: number; emptyLabel: string }) {
  const max = Math.max(1, ...data.map(d => d.value));
  if (data.length === 0 || data.every(d => d.value === 0)) {
    return (
      <div className="flex items-center justify-center rounded-xl bg-surface-2 text-sm text-subtle" style={{ height }}>
        {emptyLabel}
      </div>
    );
  }
  const step = Math.max(1, Math.ceil(data.length / 6));
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {data.map((d, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end">
            <div
              className={cx('w-full rounded-t-[4px] bg-brand transition group-hover:brightness-110', d.value === 0 && 'bg-surface-3')}
              style={{ height: `${Math.max(d.value ? 4 : 2, (d.value / max) * 100)}%`, opacity: d.value ? 0.35 + 0.65 * (d.value / max) : 1 }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-lg bg-fg px-2 py-1 text-xs whitespace-nowrap text-bg shadow-md group-hover:block">
              <span className="font-semibold">{d.value}</span> · {d.title ?? d.label}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[3px] text-[11px] text-subtle">
        {data.map((d, i) => (
          <div key={i} className="flex-1 overflow-visible text-center whitespace-nowrap">
            {i % step === 0 ? d.label : ''}
          </div>
        ))}
      </div>
    </div>
  );
}
