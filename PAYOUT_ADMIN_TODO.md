# Payout and Platform Admin Implementation TODO

This checklist records the agreed scope for the next implementation phase.
Complete the steps in order, respecting the dependencies listed below.

## Agreed product rules

- Commission is earned only after a referred student's first payment is
  confirmed. An unpaid sign-up does not count as a commission.
- An agent is not eligible to request payout until they have at least **five
  earned, unpaid commissions**.
- Once eligible, one request includes **all** of that agent's earned, unpaid
  commissions; there is no five-commission maximum.
- A request reserves its commissions so they cannot be requested twice. A
  rejected request releases those commissions for a later request.
- Admins pay manually and record the transfer reference before a request or
  its commissions are marked paid.
- Payout SLA: within **24 business hours**, Monday–Friday, 09:00–17:00 WAT.
  This is not a 24-calendar-hour promise; weekends and after-hours requests
  extend the elapsed calendar time.
- Agents submit their payout bank details. An admin verifies new or changed
  details before payout. Mask account details in views and protect stored
  account numbers.
- Build a full platform-admin experience: platform overview, student/access
  management, agent management, payouts, payments/referrals, question/provider
  health, settings, and an audit log.
- Admin accounts must be provisioned, not publicly self-registered. Keep
  privileged API checks server-side; never expose provider/payment secrets in
  admin screens.

## Step-by-step implementation

### 1. Confirm operational and security settings

- [ ] Confirm admin notification channels and recipients (recommended:
      in-app plus email).
- [ ] Define whether public holidays pause the business-hours SLA.
- [ ] Define reminders/escalations before and after the SLA deadline.
- [ ] Confirm admin account provisioning and require MFA for admin sign-in.
- [ ] Confirm the reason and confirmation requirements for account, access,
      agent, and settings changes.

**Depends on:** none.

### 2. Design and migrate the data model

- [ ] Add provisioned admin identity/role support without making a student or
      agent account an admin implicitly.
- [ ] Add payout requests and payout-request commission items, with
      concurrency-safe uniqueness so a commission cannot be in two open
      requests.
- [ ] Represent request states (submitted, processing, paid, rejected) and
      store rejection reasons, request/decision timestamps, admin actor, and
      transfer reference.
- [ ] Add agent payout destinations with protected account data, verification
      state, masked display values, and change history.
- [ ] Add in-app admin notifications and durable audit events; keep delivery
      status for email notifications if enabled.
- [ ] Make migrations safe for existing users, commissions, and payments.

**Depends on:** Step 1.

### 3. Establish secure platform-admin access

- [ ] Add a distinct admin login/route and server-side `requireAdmin` guard.
- [ ] Deny public admin registration; define a safe provisioning procedure.
- [ ] Enforce MFA and secure session/CSRF handling for admin actions.
- [ ] Add append-only audit logging for privileged reads/actions as appropriate;
      record actor, time, action, target, reason, and redacted before/after
      values.
- [ ] Add tests proving students and agents cannot access admin pages or APIs.

**Depends on:** Steps 1–2.

### 4. Implement payout eligibility and requests

- [ ] Calculate eligibility from commissions that are earned, unpaid, and not
      already reserved by an open payout request.
- [ ] Enforce the minimum of five eligible commissions on the server.
- [ ] Atomically create a request containing all eligible commissions at
      submission time; reject duplicate/concurrent submissions.
- [ ] On rejection, release the request's commissions back to eligibility.
- [ ] On payment, mark commissions paid only after an admin records the manual
      transfer reference.
- [ ] Handle commission reversal/refund cases while a request is open.
- [ ] Add tests for 0–4 ineligible, exactly 5 eligible, 6+ included in one
      request, concurrent requests, rejection/retry, and paid completion.

**Depends on:** Step 2.

### 5. Implement payout destination management

- [ ] Allow an agent to submit bank details and view only a masked version.
- [ ] Protect account numbers at rest; do not log or expose full details in
      ordinary responses.
- [ ] Require admin verification for initial details and every change before
      those details can be used for payout.
- [ ] Audit submissions, verification, and changes; prevent edits while a
      payout is being processed or define a safe change workflow.

**Depends on:** Steps 2–3.

### 6. Add admin notifications and SLA tracking

- [ ] Notify configured admins when a request is submitted (in-app and email
      are recommended).
- [ ] Calculate due time using the agreed weekday WAT business hours, with the
      holiday rule from Step 1.
- [ ] Show remaining business time and overdue status in the admin queue.
- [ ] Send configured reminders/escalations; avoid duplicate notifications and
      retain delivery outcomes.
- [ ] Notify the agent when the request is paid or rejected, including a
      rejection reason when applicable.

**Depends on:** Steps 1–4.

### 7. Build platform-admin operations APIs and console

- [ ] Provide an overview of student, agent, payment, question-provider, and
      payout health.
- [ ] Add searchable student/access and agent management with guarded,
      audited actions.
- [ ] Add the payout queue with eligibility details, masked destination,
      processing actions, transfer-reference entry, and reject reasons.
- [ ] Add payment/referral ledger monitoring and question/provider health.
- [ ] Add safe platform settings controls; secrets remain server-side and are
      never returned to the browser.
- [ ] Require confirmation and a reason for sensitive changes; show audit
      history for affected records.

**Depends on:** Steps 3–6.

### 8. Build agent payout experience

- [ ] Show earned unpaid commissions, the five-commission eligibility
      threshold, and the next-step explanation when below threshold.
- [ ] When eligible, show the full amount/count that will be included in the
      request before submission.
- [ ] Provide payout-destination setup/change and verification status.
- [ ] Show request status, business-hours SLA, paid transfer reference, or
      rejection reason.
- [ ] Keep student and agent navigation separated from the admin portal.

**Depends on:** Steps 4–6.

### 9. Verify end-to-end behavior and update operator documentation

- [ ] Test student, agent, and admin access boundaries against direct routes
      and direct API requests.
- [ ] Test payout threshold, full-balance inclusion, duplicate prevention,
      refunds/reversals, manual payment recording, and rejection retry.
- [ ] Test SLA calculations across weekdays, after-hours, weekends, and
      holidays according to the final policy.
- [ ] Test masked/encrypted bank data, change verification, notification
      delivery, overdue escalation, and audit history.
- [ ] Document admin provisioning, payout handling, escalation, recovery, and
      the manual transfer reconciliation procedure.

**Depends on:** Steps 1–8.

## Open decisions to resolve before implementation

- Admin notification recipients/channels (in-app and email are recommended).
- Public-holiday treatment and exact SLA reminder/escalation timings.
- Admin provisioning method and MFA configuration.
- Whether a commission reversal can cancel an open payout request or requires
  an admin exception workflow.
