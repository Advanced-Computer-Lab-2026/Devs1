# Payment-history demo seed

From `Devs1/server`, run:

```powershell
node scripts/seeds/seedPaymentHistory.js
```

The default student is **61-10001**. To use another existing advising student:

```powershell
node scripts/seeds/seedPaymentHistory.js --student-id=61-10003
```

The script reads `Devs1/server/.env` regardless of the shell's current directory
and connects to its `MONGODB_URI`. It prints the target student's email on success.
Use that student's existing login/password, then open **Home → Payments & Deferred Charges**.

## Prerequisites

The target must already have an active Student account and advising profile.
The database must also contain an active Advisor with an active login, a completed
academic term, and a course for the student's major with at least two credit hours.
The script validates these prerequisites before inserting fixtures and identifies
any missing prerequisite in its error message.

These are the same accounts/profiles, terms, and courses supplied by the existing
project seeds. This script does not create accounts, change passwords, or rerun
the broader database seed.

## Expected demo rows

| Tab | Demo rows | Coverage |
|---|---:|---|
| Extra-hours payments | 14 | Wallet and Gateway, each with Pending, Paid, Outstanding, Failed, Cancelled, Refunded, and Reversed |
| Deferred charges | 3 | Deferred settlement with Outstanding, Removed, and Settled |

Each row has EGP 1,600, a unique `PAYMENT-HISTORY-DEMO-V1` reference, a date, and
a related request with a real historical term, advisor and course. The payment
tab includes refund and reversal types. Removed deferred charges remain visible
with a cancelled settlement; approved requests are not marked withdrawn. Deferred ledger entries also
exist, but the page excludes them from the payment tab to avoid duplicates.

The seed adds 17 requests and 17 financial records in total. Existing history may
make the page's total counts higher. It uses the most recently completed term,
keeping these requests out of the current term's advising workflow.

Stable document IDs and insert-only upserts make reruns safe: existing demo
records, including lifecycle changes made while testing, are preserved. The
script leaves wallet balances, wallet transactions, schedules, and unrelated
records unchanged. These are history fixtures; no gateway payment or installment
operation is performed.

## Verification

The integration test exercises the seed twice, checks the page API's 14/3 rows,
all settlement options/statuses, populated relationships, preserved tester edits,
and unchanged unrelated records/wallets. It uses a randomly named isolated
database and removes its fixture documents afterward:

```powershell
node scripts/tests/testPaymentHistory.js --integration --seed
```

This verification command uses `TEST_MONGODB_URI` when set, otherwise
`MONGODB_URI`, and always overrides the database name with its isolated test name.

Verified on 2026-10-17: **9 MongoDB checks passed**, including the seed scenarios
below. All test documents in `ph_d14b084e379d40719efb01da50cfbd3f` were removed
and the fixture collections verified empty. The application database was not seeded.

| Criterion | Expected | Actual |
|---|---|---|
| Initial seed | 17 requests and 17 ledger entries; API shows 14 payments and 3 deferred charges | Pass |
| Status/option coverage | All seven payment statuses for both methods; all three deferred statuses | Pass |
| Relationships | Every displayed demo record has a related request and term | Pass |
| Rerun | Zero inserts, no duplicates, tester's status edit retained | Pass |
| Existing data | Original financial records, requests, student profiles and balances unchanged | Pass |
| Invalid target | Malformed IDs and normal-student targets rejected | Pass |

Created `seedPaymentHistory.js` and this guide; extended
`scripts/tests/testPaymentHistory.js` with the optional seed integration scenario.
Reused the existing Mongoose models and history API. No schema changes or
migrations were required. Syntax checks and the test-file whitespace check passed.
The seed is a CLI rather than an HTTP endpoint; it checks its CLI inputs and uses
Mongoose document validation plus validated upserts. Shared application login/UI
testing with these particular fixtures has not been run; the populated history
response was verified through the actual authenticated API in the isolated database.
