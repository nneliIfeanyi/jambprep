# UTME GoodScores

The project is split between this static PWA frontend and the separate
`goodscores-prep-api` PHP API. The API's `public/` directory is its web entry
point, `src/` contains server-only code, and `migrations/` contains database
migrations.

The frontend never receives the SdashAPI, Paystack, or Brevo secret keys.

## App notifications

Apply API migration `016_push_notifications.sql` after the preceding migrations
and install the API Composer dependencies. Generate one VAPID key pair with
`php tools/generate-push-keys.php` in the API directory on the server. Put the public and
private values in `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` in the
API's private environment, and set `WEB_PUSH_SUBJECT` to a contact `mailto:`
address or HTTPS URL. Keep the private key secret and retain the same key pair
across deployments; replacing it requires users to resubscribe.
On XAMPP, key generation and push encryption also require a working OpenSSL
configuration; set `OPENSSL_CONF` for PHP/Apache to the appropriate XAMPP
`openssl.cnf` if OpenSSL cannot create EC keys.

Push requires HTTPS (localhost is supported for development), browser
permission and a subscription on each device. On iOS/iPadOS users must install
the app to the home screen before enabling notifications. The app inbox works
without push permission. The notification panel's button enables or disables
push for the signed-in account on that device. Deploy the updated API before
the frontend so the button can check the subscription status.
Account-activity pushes hide details on the lock
screen; the signed-in inbox shows the message and time. Long general messages
are shortened in the push display; their full text remains in the inbox.

Admins manage drafts and view sent messages and subscriptions under App
messages. Keep the admin page open during a broadcast. Push-service acceptance
is not proof of device delivery. No cron job runs: failed or interrupted sends
must be retried manually from that page. Expired subscriptions are marked
inactive. Message and device lists are paginated.

## Database setup

Create a MySQL/MariaDB database, for example `goodscores_prep`, then import
`goodscores-prep-api/migrations/001_initial_schema.sql`, followed by
`goodscores-prep-api/migrations/002_payments_referrals.sql` and
`goodscores-prep-api/migrations/003_student_progress_devices.sql`, then
`goodscores-prep-api/migrations/004_student_account.sql` using phpMyAdmin or your hosting
control panel. The seed data reflects the published SdashAPI subject catalog.
Student question requests use the local question bank first; missing questions
are fetched from SdashAPI and stored locally. Admins can also import and manage
provider questions from the Question bank page.

For the syllabus database, also apply
`goodscores-prep-api/migrations/005_syllabus.sql`. The 23 processed documents
have SHA-256 source identifiers, extracted text for every PDF page, structured
section/topic/entry records, and page references. All are marked `needs_review`:
verify them against the supplied PDFs before treating them as authoritative
lesson or AI question material. Arabic and Music were skipped. French
and Physical and Health Education are stored without a subject-catalog link,
because they are not currently practice subjects.

The PDF extraction tools require Python and PyMuPDF 2.2 (the core package is
sufficient: `python -m pip install --no-deps PyMuPDF==2.2`). From the parent
directory, the extractor processes the supplied PDFs except Arabic, Physics,
Music, and the already-imported Agriculture PDF. Each JSON output is a review
intermediate; imports are transactional and reject duplicate source hashes:

```powershell
python .\goodscores-prep-api\tools\extract-syllabus-pdfs.py .\goodscores-prep\pdfs .\syllabus-output
Get-ChildItem .\syllabus-output\*.json | Sort-Object Name | ForEach-Object { php .\goodscores-prep-api\tools\import-syllabus.php $_.FullName }
```

For a fresh deployment with no syllabus data, add `--include-agriculture` to
the extraction command so Agriculture is included. Physics is processed separately
because its headings and formulas require a dedicated extractor:

```powershell
python .\goodscores-prep-api\tools\extract-physics-syllabus.py .\goodscores-prep\pdfs\Physics.pdf .\syllabus-output\Physics.json
php .\goodscores-prep-api\tools\import-syllabus.php .\syllabus-output\Physics.json
```

The SQL migration creates
the tables but does not populate them. Before importing into any database,
confirm the API is configured to use the intended database and check:

```sql
SELECT COUNT(*) AS documents FROM syllabus_documents;
SELECT COUNT(*) AS topics FROM syllabus_topics;
SELECT name, source_sha256 FROM syllabus_documents ORDER BY name;
```

An empty document catalog results in "No subjects available" on Practise.
If the tables do not exist, apply the missing migrations in order first. If
the catalog is empty, extract and import the approved PDFs using the commands
above in the server environment with the API's database configuration. Do not
blindly re-import an existing catalog: compare its source hashes with the JSON
files and import only missing documents. Each import is transactional and
rejects an already-imported source hash. Investigate missing topics separately
if documents exist but the topic count is zero. Arabic and Music remain
excluded as noted above; extracted content still needs review.

Physics formulas and topic mappings still need full review against the source.
Arabic right-to-left text and Music notation need separate extraction and
visual verification.

## AI tutor and practice

Apply `goodscores-prep-api/migrations/006_ai_tutor.sql` after the syllabus
migration, then apply `goodscores-prep-api/migrations/008_lesson_explanations.sql`
and `goodscores-prep-api/migrations/009_shared_lessons.sql` for lesson
explanations and shared lesson reuse, followed by `goodscores-prep-api/migrations/014_lesson_tiers.sql`
for lesson tiers. Practice offers searchable subject and
topic dropdowns and lists imported topics, including those awaiting review;
students should verify generated information against their syllabus and textbooks.
When a topic has no shared lesson for the selected tier, generating it sends the selected topic and
syllabus entries to OpenAI. The generated lesson is stored by topic and reused
for later requests; the migration backfills each topic from its latest existing
lesson. Each request still charges the selected tier's price and creates a separate user's lesson;
audio and personal explanations are not shared. A topic's row is locked during
generation to prevent concurrent requests generating duplicate lessons.
The API saves lessons per student. Standard slides and existing slide lessons
can have optional AI-generated voiceover and are exported as PowerPoint. New
comprehensive lessons use continuous sections, offer a text download and have no
voiceover. Existing saved lessons remain unchanged. Diagrams in slide lessons are
simple text-based concept flows generated with the lesson, not separate
image-model requests. The server retries once if the lesson or diagram fails
validation; validation logs contain reason codes, not lesson content. A failed
retry does not charge student credits, although provider requests may incur costs.

Apply `goodscores-prep-api/migrations/010_ai_practice.sql` to enable subject
CBT practice. Students choose one subject and topic, optionally a subtopic,
20–60 questions, and a 10–60 minute timer. Generation is free but requires an
AI credit balance of at least 50; no credits are deducted. The timer starts
when the questions are ready and continues while the student is away. New sets
are prompted to emphasize application and analysis, with plausible distractors
and explanations; AI-generated difficulty and accuracy can vary. Answers
and results are saved on the device, and a timed-out attempt is submitted on
return. AI questions are original, syllabus-informed UTME-style practice, not
official JAMB questions; accuracy and difficulty cannot be guaranteed. Imported
syllabus data remains subject to review. Generating questions requires the API
and a configured OpenAI model. Large sets can take several minutes; web server
and proxy timeouts must allow a request of up to four minutes.

Set `OPENAI_API_KEY` in the API's private environment file, never in the
frontend. New lessons and slide explanations default to `gpt-6-luna`;
`OPENAI_LESSON_MODEL` overrides that default, so update any existing deployment
override to use `gpt-6-luna`. Shared lessons generated previously remain cached
and are reused without a new model request. Optional `OPENAI_LESSON_MODEL`,
`OPENAI_VOICE_MODEL`, and `OPENAI_VOICE` settings are shown in the API's
`.env.example`. Voiceovers default to `gpt-realtime-2.1-mini` over the Realtime
API. Install the API dependencies with
`composer install --no-dev` using PHP 8.2 or newer (or deploy the resulting
`vendor` directory if the host cannot run Composer). Update existing deployment
overrides to
`OPENAI_VOICE_TRANSPORT=realtime` and `OPENAI_VOICE_MODEL=gpt-realtime-2.1-mini`
in the API environment. Overrides for the voice model must identify a Realtime
model and include `realtime` in the model name.
The server must allow outbound secure WebSockets and requests lasting at least
three minutes. Test narration accuracy, complete playback, download, and hosting
timeouts before deployment; Realtime is generative and may not read the script
exactly. New Realtime voiceovers are uncompressed WAV files; existing MP3
voiceovers remain playable and downloadable. WAV files are much larger than
MP3 files and may exceed the current 10 MB audio limit or database packet limit;
such requests fail without charging credits. No FFmpeg installation is required.
Voiceover audio is stored in MySQL: set the server's `max_allowed_packet` to
at least 16M and reconnect/restart MySQL as appropriate for the installation.
XAMPP's server setting is under `[mysqld]` in `C:\xampp\mysql\bin\my.ini`.
This is a server-wide setting; coordinate changes with other users. If an audio
file exceeds the active connection's limit, saving fails without charging credits.

AI credits are separate from paid mock access. A standard lesson costs 25 credits,
and a comprehensive lesson costs 40 credits and requests continuous text with
examples and exam-relevant detail. Standard lessons use up to 3,500 completion
tokens per provider call; comprehensive lessons use up to 7,500. Existing lessons
and cached lessons remain standard after the migration. Each tier has its own cache;
an old comprehensive slide cache is replaced when a new comprehensive lesson is generated.
An optional slide lesson voiceover costs 45 credits. Slide explanations cost 10
credits per response; comprehensive lesson section questions cost 25 credits per
response. Explanations are saved with the lesson. Students can also save a Dig
deeper question and answer to Saved lessons on the device, with its topic and section.
The app confirms the displayed 25-credit section price with the API before a new
request; older app versions must refresh rather than charging an unexpected price.
Failures roll back the charge. New student
accounts receive 100 free welcome credits at registration; existing accounts
and sales-agent accounts are not credited. Students can buy
500 credits for ₦500, 1,000 for ₦1,000, or 7,000 for ₦5,000. Credits are
added only after Paystack verification. Credits can also be granted manually
from the server with an audit reason:

```powershell
php .\goodscores-prep-api\tools\ai-credits.php student@example.com 100 "Initial AI credit grant"
```

The student header's quick-access menu shows the credit balance and activity,
saved lessons, saved audio, and bookmarked questions. Save lessons or
download its generated voiceover from the lesson viewer; bookmark questions
while reviewing a mock result. Saved lessons, audio, and bookmarks are stored
on the current device and do not sync between devices. The menu also provides
progress refresh and a device-local light/dark theme preference. Generated
lessons open in a separate viewer. Use Back in the viewer or quick-access
pages to return through in-app history; direct visits fall back to practise or
the dashboard.

PowerPoint export uses a local PptxGenJS bundle. After installing dependencies
with `npm install`, rebuild it with `npm run build:pptx`. It does not need an
AI call or additional credits.
The locally bundled Bootstrap CSS can be rebuilt with `npm run build:bootstrap`.
The locally bundled Choices.js dropdown assets can be rebuilt with
`npm run build:choices`.

With the local API database configured, the isolated credit tests use temporary
database tables and a mocked provider (no OpenAI calls):

```powershell
php .\goodscores-prep-api\tests\registration-credits-test.php
php .\goodscores-prep-api\tests\email-auth-test.php
php .\goodscores-prep-api\tests\brevo-config-test.php
foreach ($case in @('success','replay','insufficient','failure','unconfigured','voice','voice-failure','voice-replay','voice-too-large')) {
  php .\goodscores-prep-api\tests\ai-tutor-test.php $case
}
php -n .\goodscores-prep-api\tests\openai-diagram-test.php
php .\goodscores-prep-api\tests\lesson-explanations-test.php
php .\goodscores-prep-api\tests\shared-lessons-test.php
php .\goodscores-prep-api\tests\ai-practice-test.php
php .\goodscores-prep-api\tests\ai-practice-response-test.php
node --experimental-vm-modules --test .\goodscores-prep\tests\practice-cbt.test.mjs .\goodscores-prep\tests\email-auth.test.mjs
```

## Local development

Place the frontend at `C:\xampp\htdocs\goodscores-prep` and the API at
`C:\xampp\htdocs\goodscores-prep-api`. Start Apache and MySQL in XAMPP, then
open `http://localhost/goodscores-prep/`. No terminal server is needed.
Bootstrap 5.3 CSS is loaded from jsDelivr.
Lucide icons are bundled locally for offline use; their licence is in
`assets/icons/lucide.LICENSE`.

The API loads `C:\xampp\htdocs\.env` by default. Set `DB_NAME`, `DB_USER`,
`DB_PASSWORD`, and `FRONTEND_ORIGIN=http://localhost` there; use
`goodscores-prep-api/.env.example` as the variable-name reference. Prefer an
environment file outside `htdocs`, configured through `APP_ENV_FILE` in Apache.
Set `APP_ENV_FILE` in the server environment, not inside the environment file
itself; it selects which file to load before that file is read.
If it remains in `htdocs`, Apache must honor its `.htaccess`: verify that
`http://localhost/.env` returns 403. Also verify the API root `.htaccess` blocks
direct access to `src/` and `migrations/`.

The frontend uses `http://localhost/goodscores-prep-api/public` for localhost
(using the current origin) and `https://api.leadstar.com.ng/prep` on other
hosts. The local API health endpoint is
`http://localhost/goodscores-prep-api/public/api/health`; it confirms database
connectivity. Authentication uses HttpOnly session cookies and CSRF tokens.
Student sign-ins persist across browser restarts and renew for one year when
used. Signing out, clearing browser data, a signed-in password change on another device,
or one year of inactivity requires signing in again. Deployments must keep
the API's session files on persistent storage shared by all API instances.
Set `SESSION_SAVE_PATH` to a writable private directory outside the web root;
the default is the API's `storage/sessions` directory, which requires the API
web server to expose only `public/` (or enforce its access-denying `.htaccess`).
Changing the session storage location signs existing users out once.
The loader's target exam year can be changed through `examTargetYear` in
`config.js`; it does not change the year selected for mock questions.
Never commit real keys.
Action errors appear as dismissible toast notifications; successful actions
also show a toast that disappears automatically. Persistent guidance and exam
state remain on their respective pages.

The service worker checks for updates on launch and every five minutes while
visible. A new version reloads an existing client only when no exam or edited
form is at risk; otherwise it waits for a safe navigation or visibility change.
Increment `CACHE_NAME` in `sw.js` with each frontend deployment. Clients running
an older version without this update handler may need one normal navigation or
app restart before automatic updates take effect.

AI generation displays a modal with elapsed time and a time-based estimated
percentage. This is not actual provider progress and stays below 100% while the
request is pending. Leaving practise does not cancel the request, and credits
may still be charged.

Current API routes include:

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`
- `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- `POST /api/agent/register`
- `GET /api/auth/me`, `GET /api/csrf-token`
- `GET /api/catalog/subjects`, `PUT /api/onboarding/subjects`
- `GET /api/questions/years`, `POST /api/questions/fetch`, `POST /api/questions/demo`
- `POST /api/payments/activation/quote`, `POST /api/payments/activation/initialize`, `POST /api/payments/verify`
- `POST /api/paystack/webhook`, `GET /api/agent/performance`
- `POST /api/devices/authorize`, `GET /api/mock/results`, `POST /api/mock/results`
- `PATCH /api/account/profile`, `POST /api/account/password`, `POST /api/account/email-code`, `POST /api/account/verify-email`
- `GET /api/account/devices`, `POST /api/account/feedback`

Full onboarding requires exactly four subjects, including Use of English. For
Netlify and DirectAdmin, use HTTPS and a custom app/API domain under the same
site where possible so secure session cookies work reliably.
New student and agent passwords must have at least 6 characters, including an
ASCII digit and a punctuation or symbol character; the server limits them to
1024 UTF-8 bytes. Existing passwords remain valid for sign-in.

## Email verification and password recovery

Apply `goodscores-prep-api/migrations/011_email_auth.sql` and then
`goodscores-prep-api/migrations/012_optional_email_profile.sql`, followed by
`goodscores-prep-api/migrations/013_question_bank.sql`, before deploying the
updated API. The first migration marks accounts already present as verified.
Students and agents can sign in immediately after registration; welcome credits
and agent access are also available immediately. In the account profile, users
can edit their name and optional WhatsApp number and request a six-digit email
verification code. The code expires after 10 minutes and can be used once.
Email verification is required before starting either subscription or AI-credit
payments. Existing pending payments can still be confirmed.

Configure `BREVO_API_KEY`, a Brevo-verified `BREVO_SENDER_EMAIL`, and the
absolute frontend URL `FRONTEND_APP_URL` in the server-only environment.
For local development the URL can be `http://localhost/goodscores-prep/`;
production requires HTTPS. Branded transactional emails use this URL to load
`assets/icons/app-192.png` and apply the app's forest-green and lime accent
colors; make sure the logo is publicly reachable. Do not put keys in frontend
configuration.
Without these settings, verification and recovery email requests fail explicitly,
but registration remains available. Brevo accepting an email does not guarantee delivery.

Forgot password sends a single-use reset link valid for one hour. Resetting an
unverified account also verifies it. For privacy, reset requests
return the same response for eligible and ineligible addresses; an ineligible
address receives a neutral notice without a link. Requests are rate-limited.
As requested, password resets **do not sign out existing sessions**; someone
already signed in retains access. In contrast, the signed-in Change password
feature continues to sign out other sessions.

## Payments and sales referrals

Apply `goodscores-prep-api/migrations/007_credit_purchases.sql` after the AI
tutor migration before deploying the updated payment API. Existing payment rows
remain subscription purchases. The server fixes package prices and quantities
when checkout is initialized; verification and signed webhooks use the recorded
purchase and add credits exactly once. AI credit purchases do not earn referral
commissions or consume a student's first-subscription commission eligibility.

The payment tests use isolated temporary database tables and a mocked provider
(no Paystack requests):

```powershell
php .\goodscores-prep-api\tests\payment-controller-test.php
php .\goodscores-prep-api\tests\payment-service-test.php
```

For local mock testing only, you can grant an existing student access using
phpMyAdmin. Select the GoodScores database and find the student's ID:

```sql
SELECT id, email, access_expires_at FROM users WHERE email = 'student@example.com';
```

Confirm the ID, then replace `123` below with that ID:

```sql
UPDATE users
SET access_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 YEAR)
WHERE id = 123;
```

Refresh the student's dashboard to see active access. This overwrites any
existing expiry and grants access only; it does not record a payment, create
an activation code, or credit a referral commission. Use real Paystack test
payments to test the payment flow.

Set `PAYSTACK_SECRET_KEY` only in the server-side `.env`; never put it in the
frontend. Set `APP_ENCRYPTION_KEY` to a private 64-character hexadecimal key
(generate one with the command below); subscription checkout requires it before
it contacts Paystack. Set `PAYSTACK_CALLBACK_URL` to the app's actual entry URL.
For local XAMPP development, use
`http://localhost/goodscores-prep/` (keep `FRONTEND_ORIGIN=http://localhost`
for CORS). In production, use the HTTPS PWA URL, including its subfolder if
applicable, for example `https://prep.example.com/`.

The callback URL is the user's return destination, not the webhook. After
Paystack redirects back with a `reference` or `trxref`, the PWA opens its
payment-return screen and calls `POST /api/payments/verify`; the API verifies
the transaction with Paystack and activates the subscription in the database.
Separately, configure the webhook URL in the Paystack Dashboard as the
API's publicly reachable HTTPS endpoint, for example
`https://api.example.com/api/paystack/webhook`. The signed webhook can update
the payment even if the user closes the browser before returning to the app.
The callback can default to `FRONTEND_ORIGIN`, but set it explicitly when the
app is hosted in a subfolder. Configure the key, callback URL, webhook and
encryption key before accepting payments; use Paystack test keys and verify
both checkout flows before switching to live keys. The base yearly price is `ACTIVATION_BASE_PRICE_NGN` (default
₦4,500); `ACTIVATION_REFERRAL_PRICE_NGN` sets the promotional price for users with
a valid sales-agent referral code (default ₦2,900). Set any existing server
override to 2900. A code can be provided at registration or at checkout before
the first successful subscription payment; a registration referral cannot be
replaced. Checkout referrals are bound on the first successful payment.
Successful payments activate one year immediately. When someone renews before
their current access expires, the new year is added to the existing expiry.

Generate a private 32-byte encryption key and set it as `APP_ENCRYPTION_KEY`:

```powershell
php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
```

Activation codes are encrypted at rest and shown to the paying user after
server-side verification; the account is already activated when the code is
shown. Keep the encryption key stable and backed up. Losing or changing it
prevents the server from displaying previously issued codes again.

Agents register through the separate `#/agent/register` flow and sign in at
`#/agent/login`. Registration creates a dedicated agent account and assigns a
unique referral code immediately, and the agent dashboard
displays its shareable link in the Profile tab. New codes use the first three
ASCII letters of the name (padded with `X` if necessary), a hyphen, and seven
random letters or digits, for example `FRA-678HB8M`. Existing codes and links
remain unchanged. The Signups tab lists attributed users, including users who
first applied the code at checkout, with their first confirmed subscription
payment date and current payment status. Agent
accounts are separate from student accounts, and the same email cannot be used
for both. Sign out before registering or signing into a different account. The
student and agent portals have role-specific navigation; direct navigation to
the other portal returns to the account's own dashboard. Student-only API
features also reject agent sessions.

The browser uses one session cookie per browser profile, so an agent and a
student cannot stay signed in simultaneously in the same profile. Use separate
browser profiles (or a separate browser) to test both accounts at once.
Enrollment is immediate without admin approval. Registration also accepts
student `?ref=CODE` links and validates them server-side. Referred students pay
the promotional amount; all others pay the base amount. The database ledger
records a fixed ₦700 commission for a referred student's first confirmed
subscription payment at the ₦2,900 promo price; later payments do not earn another referral commission. The agent dashboard shows sign-ups,
confirmed sales, and commission totals. It is a ledger/report only—commission
approval and actual payouts are not automated in this phase.
Use Paystack test credentials and a publicly reachable HTTPS callback/webhook
to test the full flow before enabling live keys.

The next-phase payout and platform-admin requirements are tracked in
[PAYOUT_ADMIN_TODO.md](./PAYOUT_ADMIN_TODO.md).

## Student progress and devices

The Home dashboard syncs full-mock scores and subject summaries to the API.
It fetches new summaries on sign-in, reconnection, and manual refresh; navigation
uses the local cache. Pending results are retained on the device and retried.
Previously saved results without an account ID are not uploaded. Full question
and answer review remains on the original device. Provider questions are stored
in the API question bank; confirm the provider's licence permits this storage.

Paid mock preparation registers a browser profile as a device, with at most
two registered profiles per student. Sign in and authorize the device online
before downloading a full mock pack. Once a complete question set is prepared
on that device, the exam and locally saved retakes can run offline while the
saved subscription remains active. Free demos do not consume a paid-device
slot. Browser storage can be cleared or copied, so this is a deterrent rather
than hardware-level enforcement. Clearing storage can also require support to
replace a device.

Until the support console exists, an authorized operator can list a student's
devices and remove the approved device from the API host:

```powershell
php C:\xampp\htdocs\goodscores-prep-api\tools\student-devices.php list student@example.com
php C:\xampp\htdocs\goodscores-prep-api\tools\student-devices.php remove student@example.com DEVICE_ID
```

Verify the student's identity and approval before removal. The tool must be
run from the command line by an authorized operator; the student can then
register a replacement. Real-time server push, an AI tutor, and a support
admin console are not implemented yet.

## Student account and support

Students can change their display name, view their subscription and registered
browser devices, contact support, and change their password while signed in.
Changing a password signs out other sessions on their next online API request.
Five incorrect current-password attempts temporarily block password changes
for 15 minutes.
Forgotten-password recovery is available for both students and agents.

The support page links to support@goodscores.com.ng and WhatsApp
+234 704 118 4519. Feedback is sent to that email via Brevo's transactional
email API, including the student's name and account email. Set
`BREVO_API_KEY` and `BREVO_SENDER_EMAIL` in the server-only environment;
the sender address must be verified in Brevo. A missing configuration or
failed delivery is reported to the student, who can contact support directly.
Brevo accepting a message does not guarantee delivery. Feedback is limited to
one attempt per student per minute and is not stored in the application
database. Do not put keys in frontend configuration.

## UTME question preparation

Set `SDASH_API_KEY` only in the server-side private `.env`; the PWA does not
receive the token. Paid students can prepare questions from the dashboard. The
PWA caches each subject/year set in the browser's IndexedDB and merges later
fetches by question ID. A mock uses one year across all four subjects and aims
for 60 Use of English questions plus 40 for each remaining subject. Preparation
opens a subject-by-subject cache view for the selected year and reports the
counts gathered. It permits 175–180 unique questions across all four subjects;
it blocks starting if more than five are missing. Repeated provider results or
fetch limits can prevent gathering all available questions, so retry a subject
when necessary. Questions are saved on the device as they are prepared.
Use **Save offline** beside the start button to verify the app files and
question images are available on the device; retry affected subjects if images
could not be saved. Starting the exam remains possible without this verification,
but missing images may not appear offline.

The timed runner starts only when the user starts a prepared mock. It lasts two
hours, saves answers and results on the device, and includes a four-operation
calculator. Full mocks show an English-first subject selector and a separate
question map for each subject; students can switch subjects in any order.
The map shows the actual number available if some questions are missing.
Mock and demo exams can be taken in the browser or installed PWA.
Visitors can start a guest demo from the landing page without an account.
The API offers seven historical questions from the local question bank for
each eligible subject, using a fixed set from its latest available year with
at least seven text-only questions. This limits public access to the paid
question bank; subjects without enough suitable questions are not shown.
The guest demo requires internet access. Answers and results exist only in
page memory and are cleared when the visitor leaves the result page or
reloads. They are never synced to an account. The existing account-based
demo is unchanged. Deploy the companion API changes before the frontend.
The compact install banner appears above the header and can reappear when the dashboard or Mock page loads after it
is dismissed, provided the browser offers installation again. Cancelling the
browser's own install dialog consumes that offer; the browser decides whether
and when to offer another one. The banner is not shown during an exam.
In-app navigation is locked during an attempt. A full mock can be
resumed after leaving the app, but its two-hour deadline continues to run.
If the browser suspends or closes the app at time-up, the attempt is submitted
when the app resumes; answers cannot be saved after the deadline. The deadline
is device-local and depends on the device clock. Untimed demos retain their
existing automatic submission when the app is left or hidden.
The demo remains untimed and displays a static `00:00` in its timer area.

The mock question map can be collapsed without hiding Submit or Cancel. Students
can bookmark a question on the current device or report it for admin review
without leaving the exam. Offline reports remain in device storage and are
retried periodically when the app is open online with the same account signed in. Clearing
site data before sync deletes unsent reports. Admins review reports and can
edit the associated bank question from **Question reports**.

The Mock page lists the five most recent full mocks saved on this device.
Cancelling a full mock requires confirmation, does not submit a score, and
saves it locally as an attempted, cancelled mock that can be retaken. If the
deadline has already passed, the attempt is submitted instead.
With an active subscription, Retake mock starts a new two-hour attempt using
the same saved questions without fetching them again. Account and device
authorization still require the API. Results saved only on another device
cannot be retaken here.

Signed-in users with saved subjects who have never subscribed can start a free
demo from the Mock page. Users with an active or expired subscription cannot
start new demos.
Each attempt has at most seven questions from one selected subject; another
attempt can be started afterward. Demo questions are fetched server-side and
the SdashAPI key is never sent to the browser.

## Question bank and offline use

Apply `goodscores-prep-api/migrations/013_question_bank.sql` after migrations
001–012 before deploying the API. Configure `SDASH_API_KEY` in the server-only
environment. In the admin Question bank page, discover the provider's subjects
and years, then run or resume the paginated import. Each provider page contains
at most 50 questions; the server enforces a global minimum 1.35-second interval
between provider API requests, including discovery calls. The import is
idempotent and reports completion only after pagination is exhausted. Admin
edits and deletions are retained across re-imports.
Apply `goodscores-prep-api/migrations/015_question_reports.sql` after migration
013 before deploying question reporting.
Apply `goodscores-prep-api/admin/migrations/003_question_asset_failures.sql`
after the earlier admin migrations before deploying the updated question-bank
admin interface. Subject/year rows show imported image references, saved files,
missing files and recorded admin-fetch failures. Fetch missing images per row,
or view and retry failed images. Keep the admin page open while fetching;
existing server files are skipped. Missing does not mean the provider still
has the image, and failures from before this feature are not recorded.

Students select a year and prepare their four subjects. The API serves locally
stored questions when enough are available; otherwise it fetches provider pages
and stores them idempotently in MySQL. Questions and images are saved in the
device's IndexedDB/Cache Storage. Select **Save offline** after preparation to
verify that the prepared exam, images and app files are ready before disconnecting.
Account device descriptions are inferred from the browser details recorded when
each device was registered; the exact device model may not be available. Different
browsers or profiles on the same physical device can use separate slots.
Browser storage can still be evicted or cleared. The mock-preparation page can be reopened offline and
uses local questions until the saved subscription expiry. When the installed
app opens without a connection, it restores the cached Home dashboard and
Account snapshot. These are read-only offline; profile edits, payments, device
management, progress sync, AI practice, and new question downloads require a
connection. Practice explains this and links to the device's saved lessons,
voiceovers, and bookmarked questions. Saved lessons and voiceovers must have
been explicitly saved on that device while online. Completed offline exam
results are stored locally and sync when the device reconnects. The existing
device policy permits up to two authorized devices per student.

Confirm that your SdashAPI plan/licence permits the intended question import,
image retrieval, and persistent on-device retention before importing the full
archive. Check your SdashAPI balance in its dashboard; this app cannot verify
the account balance.

## Deployment

Deploy this frontend directory to Netlify or place its contents in a shared-hosting
subfolder. Its static asset and PWA paths work from either a site root or a
subfolder. Point the DirectAdmin PHP document root at the API's `public/`, set
`FRONTEND_ORIGIN` to the exact PWA origin, and keep the server `.env` outside
the public document root. Configure `FRONTEND_ORIGIN` to the exact deployed
frontend origin. The production API URL is selected automatically by
`config.js`; change it there only when deploying to a different API.
