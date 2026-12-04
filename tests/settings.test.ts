import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, isFieldVisible, registrationState, slugifyFieldId, ticketsAutoSendActive, withDefaults } from '@shared/settings';
import { sanitizeSettings } from '../worker/lib/settings';

describe('withDefaults', () => {
  it('fills options missing from older stored settings', () => {
    const s = withDefaults({ event: { name: 'Expo' }, branding: { primaryColor: '#123456' } });
    expect(s.event.name).toBe('Expo');
    expect(s.event.timezone).toBe('UTC');
    expect(s.branding.primaryColor).toBe('#123456');
    expect(s.tickets.autoSend).toBe(DEFAULT_SETTINGS.tickets.autoSend);
  });

  it('ignores values of the wrong type', () => {
    const s = withDefaults({ registration: { capacity: 'lots', open: 'yes' } });
    expect(s.registration.capacity).toBe(0);
    expect(s.registration.open).toBe(false);
  });
});

describe('sanitizeSettings', () => {
  const base = structuredClone(DEFAULT_SETTINGS);

  it('rejects duplicate or reserved field ids', () => {
    const s = structuredClone(base);
    s.registration.fields = [{ id: 'email', label: 'E-mail', type: 'email', required: true }];
    expect(() => sanitizeSettings(s)).toThrow(/field id/);
  });

  it('requires options for choice questions', () => {
    const s = structuredClone(base);
    s.registration.fields = [{ id: 'size', label: 'T-shirt', type: 'select', required: false, options: [] }];
    expect(() => sanitizeSettings(s)).toThrow(/option/);
  });

  it('never shows sensitive answers to staff and drops dangling conditions', () => {
    const s = structuredClone(base);
    s.registration.fields = [
      { id: 'national_id', label: 'ID', type: 'text', required: false, sensitive: true, showToStaff: true, showWhen: { field: 'gone', equals: 'x' } },
    ];
    const out = sanitizeSettings(s).registration.fields[0]!;
    expect(out.showToStaff).toBe(false);
    expect(out.showWhen).toBeNull();
  });

  it('falls back to email de-duplication when the chosen field is removed', () => {
    const s = structuredClone(base);
    s.registration.dedupBy = 'student_no';
    expect(sanitizeSettings(s).registration.dedupBy).toBe('email');
  });

  it('cleans colours, URLs and time zones', () => {
    const s = structuredClone(base);
    s.branding.primaryColor = 'red';
    s.event.mapUrl = 'javascript:alert(1)';
    s.event.timezone = 'Mars/Olympus';
    const out = sanitizeSettings(s);
    expect(out.branding.primaryColor).toBe('#4f46e5');
    expect(out.event.mapUrl).toBe('');
    expect(out.event.timezone).toBe('UTC');
  });
});

describe('registration state and auto-send', () => {
  const s = withDefaults({ event: { name: 'Expo' }, registration: { open: true, capacity: 2 } });

  it('reports full, closed and open', () => {
    expect(registrationState(s, 1)).toBe('open');
    expect(registrationState(s, 2)).toBe('full');
    expect(registrationState({ ...s, registration: { ...s.registration, closesAt: '2000-01-01T00:00:00.000Z' } }, 0)).toBe('closed');
    expect(registrationState(withDefaults({}), 0)).toBe('not_configured');
  });

  it('starts sending tickets at the scheduled time', () => {
    const at = Date.parse('2030-05-01T10:00:00Z');
    const sched = withDefaults({ tickets: { autoSend: 'scheduled', autoSendFrom: '2030-05-01T10:00:00.000Z' } });
    expect(ticketsAutoSendActive(sched, at - 1)).toBe(false);
    expect(ticketsAutoSendActive(sched, at)).toBe(true);
  });
});

describe('form helpers', () => {
  it('slugifies labels including Turkish characters', () => {
    expect(slugifyFieldId('Öğrenci Numarası')).toBe('ogrenci_numarasi');
    expect(slugifyFieldId('T.C. Kimlik No')).toBe('t_c_kimlik_no');
    expect(slugifyFieldId('123 abc')).toBe('field_123_abc');
  });

  it('evaluates conditional questions', () => {
    const f = { id: 'uni', label: 'University', type: 'text' as const, required: true, showWhen: { field: 'role', equals: 'Student' } };
    expect(isFieldVisible(f, { role: 'Student' })).toBe(true);
    expect(isFieldVisible(f, { role: 'Professional' })).toBe(false);
  });
});
