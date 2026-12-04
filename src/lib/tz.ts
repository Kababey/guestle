// <input type="datetime-local"> has no time zone. These helpers make the admin
// enter times in the *event's* time zone, regardless of where the admin is.

function offsetMs(utcMs: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(utcMs))
      .map(p => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return asUtc - utcMs;
}

/** ISO instant → "YYYY-MM-DDTHH:mm" wall-clock time in `tz`. */
export function toLocalInput(iso: string, tz: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms + offsetMs(ms, tz)).toISOString().slice(0, 16);
}

/** "YYYY-MM-DDTHH:mm" wall-clock time in `tz` → ISO instant. */
export function fromLocalInput(value: string, tz: string): string {
  if (!value) return '';
  const guess = Date.parse(`${value}:00Z`);
  if (Number.isNaN(guess)) return '';
  let ms = guess - offsetMs(guess, tz);
  ms = guess - offsetMs(ms, tz); // second pass handles DST transitions
  return new Date(ms).toISOString();
}

export function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['UTC'];
  }
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
