/**
 * Guestle — send Google Form responses to your Guestle registration webhook.
 *
 * Setup (5 minutes):
 *   1. Open your Google Form → ⋮ → Script editor (Extensions → Apps Script).
 *   2. Replace the default code with this file and save.
 *   3. Project Settings (gear icon) → Script properties → add:
 *        GUESTLE_URL    https://<your-guestle-domain>/api/webhooks/registrations
 *        GUESTLE_SECRET <the WEBHOOK_SECRET you set on the Worker>
 *   4. Triggers (clock icon) → Add trigger:
 *        Function: onFormSubmit · Event source: From form · Event type: On form submit
 *   5. Run `testConnection` once and authorise the script.
 *   6. Optional: run `sendExistingResponses` once to import earlier submissions.
 *
 * Name your form questions like the questions in Guestle (Settings → Registration),
 * or use the field ID as the question title. "Name", "First name", "Last name" and
 * "Email" (also in Turkish: "Ad Soyad", "E-posta") are recognised automatically.
 * Turn on "Collect email addresses" in the form settings to send the respondent's email.
 */

function config_() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('GUESTLE_URL');
  const secret = props.getProperty('GUESTLE_SECRET');
  if (!url || !secret) throw new Error('Set GUESTLE_URL and GUESTLE_SECRET in Project Settings → Script properties.');
  return { url: url, secret: secret };
}

function toPayload_(response) {
  const payload = {};
  const email = response.getRespondentEmail();
  if (email) payload['Email'] = email;
  response.getItemResponses().forEach(function (item) {
    const answer = item.getResponse();
    payload[item.getItem().getTitle().trim()] = Array.isArray(answer) ? answer.join(', ') : answer;
  });
  return payload;
}

function post_(payload) {
  const cfg = config_();
  const res = UrlFetchApp.fetch(cfg.url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + cfg.secret },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  return { status: res.getResponseCode(), body: res.getContentText() };
}

/** Trigger: runs on every new submission. Retries once on server errors. */
function onFormSubmit(e) {
  const payload = toPayload_(e.response);
  let result = post_(payload);
  if (result.status >= 500) {
    Utilities.sleep(2000);
    result = post_(payload);
  }
  if (result.status >= 300) console.error('Guestle rejected the submission', result.status, result.body);
}

/** Run once from the editor to check the URL and secret. */
function testConnection() {
  const result = post_({ Name: 'Test Person', Email: 'test-' + Date.now() + '@example.org' });
  console.log(result.status, result.body);
  if (result.status >= 300) throw new Error('Webhook returned ' + result.status + ': ' + result.body);
  console.log('Connected. A test guest was created — delete it from the Guests page.');
}

/** Run once to import responses submitted before the trigger existed. */
function sendExistingResponses() {
  const responses = FormApp.getActiveForm().getResponses();
  let ok = 0;
  let failed = 0;
  responses.forEach(function (response) {
    const result = post_(toPayload_(response));
    if (result.status < 300) ok++;
    else failed++;
    Utilities.sleep(150);
  });
  console.log('Sent ' + ok + ' responses, ' + failed + ' failed.');
}
