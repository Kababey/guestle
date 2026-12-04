#!/usr/bin/env node
// Fills a LOCAL Guestle instance with a demo event, guests and check-ins.
// Usage: start `npm run dev` (with DEV_LOGIN=true in .dev.vars), then
//   node scripts/seed-demo.mjs [http://localhost:5173] [en|tr]

const base = process.argv[2] ?? 'http://localhost:5173';
const locale = process.argv[3] === 'tr' ? 'tr' : 'en';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
  console.error('Refusing to seed anything but a local development server.');
  process.exit(1);
}

let cookie = '';
async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', origin: base, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const day = new Date();
day.setUTCDate(day.getUTCDate() + 21);
day.setUTCHours(6, 30, 0, 0);
const end = new Date(day.getTime() + 8.5 * 3_600_000);

const tr = locale === 'tr';
const settings = {
  event: {
    name: tr ? 'Açık Kaynak Zirvesi 2027' : 'Open Source Summit 2027',
    tagline: tr ? 'Topluluk, kod ve gelecek üzerine bir günlük buluşma.' : 'A one-day gathering about community, code and what comes next.',
    organizer: tr ? 'Topluluk Teknoloji Kulübü' : 'Community Tech Collective',
    description: tr
      ? 'Panel, atölye ve tanışma alanlarıyla dolu bir gün. Katılım ücretsizdir; girişte QR biletinizi göstermeniz yeterli.'
      : 'Talks, hands-on workshops and plenty of time to meet people. Admission is free — just show your QR ticket at the door.',
    startsAt: day.toISOString(),
    endsAt: end.toISOString(),
    timezone: 'Europe/Istanbul',
    venueName: tr ? 'Kültür ve Kongre Merkezi' : 'Riverside Convention Centre',
    venueAddress: tr ? 'Üniversiteler Mah., Dumlupınar Blv., Çankaya/Ankara' : '12 Harbour Street, Springfield',
    mapUrl: 'https://maps.google.com/?q=convention+centre',
    agenda: [
      { time: '09:30', title: tr ? 'Kayıt ve karşılama' : 'Registration & coffee', detail: '' },
      { time: '10:00', title: tr ? 'Açılış konuşmaları' : 'Opening keynote', detail: tr ? 'Organizasyon komitesi' : 'Organising committee' },
      { time: '11:00', title: tr ? 'Panel: Açık kaynağın geleceği' : 'Panel: The future of open source', detail: 'Ada Lovelace · Grace Hopper · Linus Torvalds' },
      { time: '12:30', title: tr ? 'Öğle arası ve tanışma' : 'Lunch & networking', detail: '' },
      { time: '14:00', title: tr ? 'Atölyeler' : 'Workshops', detail: tr ? 'Üç paralel oturum' : 'Three parallel tracks' },
      { time: '17:00', title: tr ? 'Kapanış' : 'Closing', detail: '' },
    ],
    info: [
      { title: tr ? 'Ulaşım' : 'Getting there', body: tr ? 'Ana kapıdan her 15 dakikada bir ring servisi vardır.' : 'A shuttle runs every 15 minutes from the main gate. Bike parking is available at the north entrance.' },
    ],
    links: [
      { label: 'Website', url: 'https://example.org' },
      { label: 'Instagram', url: 'https://instagram.com/example' },
    ],
    contactEmail: 'hello@example.org',
  },
  branding: { primaryColor: '#4f46e5', locale, logoVersion: '' },
  registration: {
    open: true,
    closesAt: '',
    capacity: 500,
    dedupBy: 'email',
    fields: [
      { id: 'phone', label: tr ? 'Telefon' : 'Phone', type: 'tel', required: false, showToStaff: false },
      {
        id: 'role',
        label: tr ? 'Durumunuz' : 'I am a…',
        type: 'radio',
        required: true,
        options: tr ? ['Öğrenci', 'Çalışan', 'Akademisyen'] : ['Student', 'Professional', 'Academic'],
        showToStaff: true,
      },
      {
        id: 'university',
        label: tr ? 'Üniversite' : 'University',
        type: 'text',
        required: true,
        showToStaff: true,
        showWhen: { field: 'role', equals: tr ? 'Öğrenci' : 'Student' },
      },
      { id: 'organization', label: tr ? 'Kurum' : 'Company', type: 'text', required: false, showToStaff: true, showWhen: { field: 'role', equals: tr ? 'Çalışan' : 'Professional' } },
      { id: 'national_id', label: tr ? 'T.C. Kimlik No' : 'National ID number', type: 'text', required: false, sensitive: true, help: tr ? 'Güvenlik listesi için gereklidir.' : 'Required by the venue security. Stored encrypted.' },
    ],
    successMessage: '',
    consentText: tr ? 'Bilgileriniz yalnızca etkinlik girişi için kullanılır.' : 'We only use your details to manage admission to this event.',
  },
  tickets: { autoSend: 'on', autoSendFrom: '', emailSubject: '', emailIntro: '' },
  certificates: { templateVersion: '', nameX: 0.5, nameY: 0.5, nameSize: 0.045, nameColor: '#111827', font: 'serif', title: '', emailSubject: '', emailIntro: '' },
  email: { fromName: '', replyTo: '' },
};

const FIRST = ['Ada', 'Alan', 'Grace', 'Linus', 'Margaret', 'Tim', 'Barbara', 'Dennis', 'Hedy', 'Ken', 'Radia', 'Guido', 'Frances', 'Brian', 'Katherine', 'Donald', 'Elif', 'Mehmet', 'Zeynep', 'Can', 'Ayşe', 'İlkay', 'Şule', 'Oğuz'];
const LAST = ['Lovelace', 'Turing', 'Hopper', 'Torvalds', 'Hamilton', 'Berners-Lee', 'Liskov', 'Ritchie', 'Lamarr', 'Thompson', 'Perlman', 'van Rossum', 'Allen', 'Kernighan', 'Johnson', 'Knuth', 'Yılmaz', 'Demir', 'Kaya', 'Çelik', 'Şahin', 'Öztürk'];
const ROLES = settings.registration.fields[1].options;
const pick = (a, i) => a[i % a.length];

await call('POST', '/api/auth/dev', { email: 'owner@example.com', name: 'Olivia Owner' });
await call('PUT', '/api/admin/settings', settings);
console.log('✓ event settings');

const rows = Array.from({ length: 64 }, (_, i) => {
  const firstName = pick(FIRST, i * 7);
  const lastName = pick(LAST, i * 5 + 3);
  const role = pick(ROLES, i);
  return {
    firstName,
    lastName,
    email: `${firstName}.${lastName}.${i}`.toLowerCase().normalize('NFKD').replace(/[^a-z0-9.]/g, '') + '@example.org',
    answers: {
      phone: `+90 5${String(300000000 + i * 7919).slice(0, 9)}`,
      role,
      ...(role === ROLES[0] ? { university: pick(['METU', 'Bilkent', 'Hacettepe', 'MIT', 'ETH Zürich'], i) } : {}),
      ...(role === ROLES[1] ? { organization: pick(['Acme Corp', 'Globex', 'Initech', 'Umbrella'], i) } : {}),
      national_id: String(10000000000 + i * 104729),
    },
  };
});
const imported = await call('POST', '/api/guests/import', { rows, sendTickets: false });
console.log(`✓ ${imported.created} guests imported (${imported.duplicates} already there)`);

const list = await call('GET', '/api/guests?pageSize=100');
let checked = 0;
for (const g of list.items.slice(0, 27)) {
  const r = await call('POST', '/api/checkin', { code: g.code });
  if (r.status === 'checked_in') checked++;
}
console.log(`✓ ${checked} guests checked in`);

// A couple of extra team members waiting for approval.
for (const email of ['sam.staff@example.org', 'dana.door@example.org']) {
  const prev = cookie;
  cookie = '';
  await call('POST', '/api/auth/dev', { email, name: email.split('@')[0].replace('.', ' ').replace(/\b\w/g, c => c.toUpperCase()) });
  cookie = prev;
}
console.log('✓ 2 staff accounts waiting for approval');
console.log(`\nOpen ${base}/login and sign in as owner@example.com`);
