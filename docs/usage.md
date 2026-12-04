# Running an event with Guestle

A guide for organisers, from the first sign-in to sending certificates after the event. For installing Guestle, see [deploy.md](deploy.md); for email setup, see [email.md](email.md).

**Contents**

1. [Roles](#1-roles)
2. [Set up your event](#2-set-up-your-event)
3. [Design the registration form](#3-design-the-registration-form)
4. [Decide how tickets are sent](#4-decide-how-tickets-are-sent)
5. [Open registration](#5-open-registration)
6. [Manage guests](#6-manage-guests)
7. [Build your door team](#7-build-your-door-team)
8. [On the day: check-in](#8-on-the-day-check-in)
9. [After the event](#9-after-the-event)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Roles

| Role | Can do |
| --- | --- |
| **Staff** | Scan tickets, search the guest list, check guests in by hand, resend a guest's ticket. |
| **Admin** | Everything staff can do, plus settings, emails, certificates, importing and exporting guests, and approving staff. |
| **Owner** | Everything, including making people admins. Addresses in `OWNER_EMAILS` are always owners. |

Sign in at `https://<your-domain>/login`. The first time an owner signs in, the dashboard shows a **Get your event ready** checklist that links to each step below.

## 2. Set up your event

**Settings → Event**

- **Basics** — event name, tagline, organiser, contact email and a description. They appear on the event page, tickets and emails.
- **Date and place** — pick the **Time zone** first; every time you enter is in that zone, wherever you are. Then the start and end, venue, address and a **Map link** (Google Maps, Apple Maps or OpenStreetMap).
- **Agenda** — sessions with a time, title and optional speakers or details. Use the arrows to reorder.
- **More information** — extra sections such as transport, parking or what to bring.
- **Links** — your website and social media.

**Settings → Branding**

- **Brand colour** — used for buttons, links, tickets and emails. Pick a preset or enter any hex colour.
- **Logo** — a wide PNG with a transparent background works best. Large images are resized automatically.
- **Language** — English or Türkçe, for the event page, emails and the staff app.

Press **Save changes** at the bottom of the screen. Open **Event page** in the sidebar to see the result.

## 3. Design the registration form

**Settings → Registration**

First name, last name and email are always asked. Add your own questions with **Add question**:

| Type | Use for |
| --- | --- |
| Short text / Long text | Names of schools or companies, comments |
| Email, Phone, Number, Date | Validated input |
| Dropdown / Multiple choice | A fixed list of options (one per line) |
| Checkbox | Consent, or a yes/no question |

Options for each question:

- **Required** — the form can't be sent without it.
- **Only ask when** — show the question only after a certain answer, e.g. ask for *University* only when *I am a…* is *Student*.
- **Show to check-in staff** — shown in the guest list and on the scanner after a successful scan (e.g. *Student* · *METU*). Useful for colour-coded badges or separate entrances.
- **Sensitive — encrypt and hide from staff** — for ID numbers and similar. Answers are encrypted in the database, hidden from staff, and visible only to admins (**Show hidden answers**, or the CSV export).
- **Field ID** — the name used in exports and webhooks. It's set from the question automatically; change it only before the first registration.

Then:

- **Detect duplicates by** — *Email address* by default, or a question such as a national ID number. A second registration with the same value isn't added again.
- **Capacity** — the maximum number of guests (0 = unlimited). When it's reached, the event page shows *This event is full*.
- **Close automatically at** — optional deadline.
- **Messages** — the text shown **After registering**, and a **Privacy note** under the form (for example your data protection notice).

Use **Preview** to open the event page in a new tab.

## 4. Decide how tickets are sent

**Settings → Tickets & email**, under **When are tickets sent?**

| Option | What happens | Good for |
| --- | --- | --- |
| **Right after registering** | Each guest gets their QR ticket within a minute. | Most events. |
| **From a date** | Registrations before the date wait; registrations after it get their ticket immediately. | Announcing details later, or sending everyone's tickets on the same day. |
| **When I send them** | Nothing is sent until you press **Send N tickets** on the Guests page. | Reviewing or selecting registrations first, or more registrations than your email provider's daily allowance. |

You can also change the **Subject** and **Message** of the ticket email. Agenda, venue and extra sections are added automatically. **Preview (saved version)** shows the email exactly as guests receive it. **Sender name** and **Reply-to address** control who the email comes from and where replies go.

Before going live, open **Emails** in the sidebar and use **Send test email**. If it says email isn't configured, follow [email.md](email.md).

> **Free email plans have daily limits** (Brevo 300 a day, Resend 100 a day). With more registrations than that, choose **When I send them** or **From a date**. Ask whoever deployed Guestle to set `EMAIL_DAILY_LIMIT`; Guestle then pauses at the limit and continues automatically the next day.

## 5. Open registration

Turn on **Registration is open** in **Settings → Registration** and save. Share your event page — the address of your Guestle site, e.g. `https://tickets.example.org`.

Other ways to add guests:

- **Import** on the Guests page — upload a CSV (from Excel or Google Sheets: *Download as CSV*). Guestle recognises name and email columns in English and Turkish and lets you match the rest to your questions. Choose whether to **Email tickets to imported guests**.
- **Add guest** on the Guests page — one person at a time.
- **Google Forms, Tally, Typeform or Zapier** — see [integrations.md](integrations.md).

Each guest gets an email with a QR code and a link to their ticket page, which has **Add to calendar** and **Directions** buttons.

## 6. Manage guests

The **Guests** page lists everyone. Search by name, email or ticket code; accents and Turkish letters don't matter (`sule` finds *Şule*). Filter by **Checked in**, **Not arrived**, **Ticket not sent** or **Email failed**.

Click a name to open the guest:

| Action | When to use it |
| --- | --- |
| **Check in** | The guest can't show their QR code. |
| **Send ticket / Resend ticket** | The guest didn't receive their email or lost it. |
| **Open ticket** | Show the guest their ticket on your screen. |
| **Edit** *(admin)* | Fix a typo in a name or email. |
| **New ticket code** *(admin)* | A ticket was shared or leaked. The old QR code stops working immediately and scans as *Replaced ticket*. Send the new ticket afterwards. |
| **Undo check-in** *(admin)* | Someone was checked in by mistake. |
| **Delete** *(admin)* | Remove the guest and their data. |

**Send N tickets** sends every ticket that hasn't been sent yet. Emails go out in batches of about 20 a minute, so large lists take a few minutes. Watch progress on the **Emails** page, where **Retry failed** resends failed emails.

**Export** downloads a CSV of all guests with every answer, ticket status and check-in time — for venue security lists, for example. Sensitive answers are included, so treat the file carefully.

## 7. Build your door team

1. Send your volunteers the sign-in link: `https://<your-domain>/login`.
2. They sign in with Google or an emailed link and see *Waiting for approval*.
3. Open **Team**. New people appear under **Waiting for approval** — choose **Approve** or **Decline**. Their screen updates by itself within about 15 seconds.
4. Owners can promote trusted people to **Admin** with the role menu.

**Revoke** signs someone out immediately and blocks them; the bin icon removes them completely.

## 8. On the day: check-in

### Before doors open

- [ ] Every staff member has signed in on their phone and opened **Check-in** once to allow camera access.
- [ ] Do a test scan with your own ticket, then have an admin undo it (Guests page → your name → **Undo check-in**).
- [ ] Phones are charged; bring a power bank.
- [ ] There's mobile data or Wi-Fi at the door. Scans are checked live; without a connection the scanner says so and admits nobody.
- [ ] Ask guests to turn up their screen brightness.

### Scanning

Open **Check-in** and point the camera at the QR code. The whole screen turns a colour, with a sound and vibration:

| Screen | Meaning | What to do |
| --- | --- | --- |
| 🟩 **Welcome!** + name | Checked in. Answers marked *Show to check-in staff* appear under the name. | Let them in. |
| 🟧 **Already checked in** | This ticket was already used. Shows when, and by which staff member. | Ask for ID; it may be a shared screenshot. |
| 🟥 **Replaced ticket** | An admin issued a new code for this guest. | Ask the guest for their latest email. |
| 🟥 **Invalid ticket** | The code doesn't belong to this event. | Search the guest by name on the Guests page. |
| ⬛ **Could not verify** | No connection. Nobody was checked in. | Wait for the connection, or check the guest in by name later. |

Tap anywhere to continue, or wait a few seconds. Several phones can scan at once; the same ticket can never be admitted twice, even when two people scan it at the same moment.

No camera, or a damaged QR code? Use **Enter code** and type the 20-character code printed under the QR code, or search the guest on the **Guests** page and press **Check in**.

### Keeping an eye on things

The **Dashboard** shows arrivals live: how many have checked in, check-ins per 15 minutes, and the latest scans (including rejected ones).

## 9. After the event

### Certificates of attendance

**Certificates → Design**

- Without a background, Guestle uses a clean built-in design in your brand colour; change its **Title** if you like.
- With **Upload background** (ideally A4, 3508 × 2480 px), click on the preview where the name should go, then adjust **Font**, **Size** and **Colour**.
- Edit the email **Subject** and **Message**, then **Save design**.

**Certificates → Recipients**

1. **Issue certificates** creates one for every checked-in guest.
2. **Add people** for speakers, volunteers or anyone else: paste `Name, email` lines or upload a CSV.
3. **Email certificates** sends each person a personal link. Recipients can download a PNG or PDF, and anyone with the link can see that the certificate is genuine.

### Wrapping up

- Turn off **Registration is open**.
- **Export** the guest list if you need it for reports.
- **Revoke** door staff on the **Team** page.
- Delete personal data you no longer need (see [deploy.md](deploy.md#after-the-event)).

## 10. Troubleshooting

**A guest didn't get their ticket.**
Check the **Emails** page. If the email failed, the error is shown; use **Retry failed**. If it was sent, it's probably in spam: use **Resend ticket**, or let them in by name at the door. Setting up SPF/DKIM for your domain ([email.md](email.md)) keeps tickets out of spam.

**Tickets stopped sending part-way.**
You probably reached your email provider's daily allowance. Sending continues by itself the next day if `EMAIL_DAILY_LIMIT` is set; otherwise retry failed emails then.

**The event page says registration is closed, but I didn't close it.**
Check **Close automatically at** and **Capacity** in Settings → Registration.

**Times are off by a few hours.**
Check **Time zone** in Settings → Event, then re-enter the times.

**A staff member can't sign in.**
They may still be waiting for approval (**Team** page). With Google sign-in in *testing* mode, their address must be added as a test user in Google Cloud Console.

**The scanner shows "Camera unavailable".**
Allow camera access for the site in the browser settings, make sure no other app is using the camera, then **Try again**. **Enter code** always works.

**Someone registered twice.**
Registrations with the same email (or your chosen duplicate question) aren't added again. If they used different emails, delete one of the guests.

**Will we hit Cloudflare's free limits?**
An event of a few thousand guests uses well under 10% of the daily allowances. See [architecture.md](architecture.md#request-budget-for-a-typical-event).
