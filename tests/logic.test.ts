import { describe, expect, it } from 'vitest';
import { withDefaults } from '@shared/settings';
import { guessColumns, hasHeader, parseCsv, splitName } from '../src/lib/csv';
import { fromLocalInput, toLocalInput } from '../src/lib/tz';
import { decrypt, encrypt, hmac, isCode, randomCode, timingSafeEqual } from '../worker/lib/crypto';
import { foldText, validateGuest } from '../worker/lib/guests';

const SECRET = 'test-secret-that-is-long-enough';

describe('crypto', () => {
  it('round-trips encrypted values with a fresh IV each time', async () => {
    const a = await encrypt(SECRET, '12345678901');
    const b = await encrypt(SECRET, '12345678901');
    expect(a).not.toBe(b);
    expect(await decrypt(SECRET, a)).toBe('12345678901');
    await expect(decrypt('another-secret-entirely', a)).rejects.toThrow();
  });

  it('produces stable HMACs for de-duplication', async () => {
    expect(await hmac(SECRET, 'email:a@b.co')).toBe(await hmac(SECRET, 'email:a@b.co'));
    expect(await hmac(SECRET, 'email:a@b.co')).not.toBe(await hmac(SECRET, 'email:c@d.co'));
  });

  it('generates unambiguous ticket codes', () => {
    for (let i = 0; i < 200; i++) {
      const code = randomCode();
      expect(isCode(code)).toBe(true);
      expect(code).not.toMatch(/[ILOU]/);
    }
    expect(isCode('lowercase0000000000a')).toBe(false);
  });

  it('compares tokens in constant time', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('guest validation', () => {
  const settings = withDefaults({
    registration: {
      fields: [
        { id: 'role', label: 'Role', type: 'radio', required: true, options: ['Student', 'Other'] },
        { id: 'uni', label: 'University', type: 'text', required: true, showWhen: { field: 'role', equals: 'Student' } },
        { id: 'kvkk', label: 'I agree', type: 'checkbox', required: true },
      ],
    },
  });

  it('requires conditional questions only when they are shown', () => {
    const base = { firstName: 'Ada', email: 'ada@example.org' };
    expect(validateGuest(settings, { ...base, answers: { role: 'Other', kvkk: 'yes' } }).errors).toEqual({});
    expect(validateGuest(settings, { ...base, answers: { role: 'Student', kvkk: 'yes' } }).errors).toEqual({ uni: 'required' });
  });

  it('drops answers to hidden questions and normalises checkboxes', () => {
    const { value } = validateGuest(settings, { firstName: 'Ada', email: 'ADA@Example.org', answers: { role: 'Other', uni: 'METU', kvkk: 'Evet' } });
    expect(value.email).toBe('ada@example.org');
    expect(value.answers).toEqual({ role: 'Other', kvkk: 'yes' });
  });

  it('rejects unknown choices from the public form but not from trusted imports', () => {
    const input = { firstName: 'Ada', email: 'ada@example.org', answers: { role: 'Pirate', kvkk: 'yes' } };
    expect(validateGuest(settings, input).errors.role).toBe('invalid_option');
    expect(validateGuest(settings, input, { strict: false }).errors).toEqual({});
  });

  it('folds Turkish and accented text for search', () => {
    expect(foldText('İLKAY Şahin Çağrı')).toBe('ilkay sahin cagri');
    expect(foldText('José  Müller')).toBe('jose muller');
  });
});

describe('CSV import', () => {
  it('parses quoted fields, semicolons and a BOM', () => {
    const rows = parseCsv('﻿Ad Soyad;E-posta\r\n"Yılmaz, Ali";ali@example.org\r\n"Say ""hi""";x@example.org\n');
    expect(rows).toEqual([
      ['Ad Soyad', 'E-posta'],
      ['Yılmaz, Ali', 'ali@example.org'],
      ['Say "hi"', 'x@example.org'],
    ]);
  });

  it('recognises English and Turkish headers and custom questions', () => {
    expect(guessColumns(['Adı Soyadı', 'E-posta Adresi', 'Bölüm'], [{ id: 'department', label: 'Bölüm' }])).toEqual(['full', 'email', 'field:department']);
    expect(guessColumns(['First name', 'Surname', 'Email'], [])).toEqual(['first', 'last', 'email']);
    expect(hasHeader([['ada@example.org', 'Ada']])).toBe(false);
  });

  it('splits full names on the last space', () => {
    expect(splitName('Mehmet Ali Yılmaz')).toEqual({ first: 'Mehmet Ali', last: 'Yılmaz' });
    expect(splitName('Cher')).toEqual({ first: 'Cher', last: '' });
  });
});

describe('event time zone conversion', () => {
  it('round-trips wall-clock times in the event time zone', () => {
    const iso = fromLocalInput('2026-05-14T09:30', 'Europe/Istanbul');
    expect(iso).toBe('2026-05-14T06:30:00.000Z');
    expect(toLocalInput(iso, 'Europe/Istanbul')).toBe('2026-05-14T09:30');
  });

  it('handles daylight saving time', () => {
    expect(fromLocalInput('2026-07-01T12:00', 'America/New_York')).toBe('2026-07-01T16:00:00.000Z');
    expect(fromLocalInput('2026-01-15T12:00', 'America/New_York')).toBe('2026-01-15T17:00:00.000Z');
  });
});
