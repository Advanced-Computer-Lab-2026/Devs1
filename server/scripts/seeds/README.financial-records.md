# Staff financial-record seed — requirements 99–101

Run from `Devs1/server`:

```powershell
node scripts/seeds/seedFinancialRecords.js
```

This targets existing advising students **61-10001** and **61-10003** and adds
**34 financial records and 34 linked extra-hours requests** in a completed term.
It reads `server/.env` and uses its `MONGODB_URI`.

To select different existing students:

```powershell
node scripts/seeds/seedFinancialRecords.js --students=61-10001,61-10006
```

The selected students must have active Student accounts. An active Advisor with
an active account, a completed academic term, and a course for each selected
student's major with at least two credit hours must already exist. Missing
prerequisites produce an error; the seed does not create accounts or reset data.

Log in as **Coordinator or Administrator**, then open **Home → Financial records**.
The command prints example student IDs, complete request IDs, transaction
references, deferred-charge references, and Cairo date ranges you can copy into
the search/filter controls.

| Test | Input or action | Expected result on a fresh seed |
|---|---|---|
| All seeded rows | Search `PAYMENT-HISTORY-DEMO-V1:` | 34 records across both students, with a second page |
| Student search | Search `61-10001` or `61-10003` | That student's records; 17 demo records per student |
| Request search | Copy a printed request ID | The corresponding demo financial record |
| Transaction search | `PAYMENT-HISTORY-DEMO-V1:61-10001:WALLET:PAID` | One wallet payment |
| Deferred reference | `PAYMENT-HISTORY-DEMO-V1:61-10003:DEFERRED:OUTSTANDING` | One outstanding deferred charge |
| Combined filters | Search seed prefix, choose Deferred + Outstanding | One outstanding deferred record per selected student |
| Date filters | Use a printed Cairo date range | Records in that range, including both end dates |
| Details | Select View details on any result | Correct student, request, term, itemized cost, amount, option, references and status |

Each student receives 14 payment/refund/reversal records covering Wallet and
Gateway across all seven FinancialRecord statuses, plus three Deferred records.
Deferred ledger statuses are **Outstanding**, **Cancelled** and **Paid**; their
embedded request charge statuses are **Outstanding**, **Removed** and **Settled**.
The staff page filters the ledger's status. Amounts are EGP 1,600 and dates are
distributed across the historical term. Any existing non-demo history remains
visible and may increase counts unless you search the seed prefix.

The new command reuses `seedPaymentHistory.js`; its stable IDs and insert-only
upserts prevent duplicates if either seed has already been run. Reruns preserve
tester changes to existing demo records. The seed does not change wallet balances,
wallet transactions, schedules, passwords, or unrelated financial records.
Approved fixtures use settlement cancellation/refund states instead of marking
approved requests withdrawn.

## Verification

```powershell
node scripts/tests/testFinancialRecords.js --integration --seed
```

The test uses a randomly named isolated MongoDB database. It seeds twice, verifies
all 34 records through the actual staff API, tests all four search examples, date
filters and details, preserves an edited status on rerun, and checks original
records/balances are unchanged. It also rejects duplicate, malformed and missing
student targets. Test fixture documents are deleted and verified empty afterward.

Files: `seedFinancialRecords.js` adds the staff command; `testFinancialRecords.js`
adds its optional integration check. The existing `seedPaymentHistory.js` was
corrected to keep approved demo requests out of the pre-approval withdrawal state,
and its usage guide was updated. No schema changes or migrations are required.

Verified on 2026-10-17: **14 checks passed** with
`node scripts/tests/testFinancialRecords.js --integration --seed`.
All fixture documents in isolated database `fr_ef76fc72a7ae441db4570896801d7318`
were removed and verified absent. The application database was not seeded.
Node syntax checks passed for both seed files and the extended test suite.

| Seed criterion | Expected | Actual |
|---|---|---|
| Two students | 34 financial records and 34 linked requests | Pass |
| Search examples | Student, full request ID, transaction and deferred references find the relevant rows | Pass |
| Filtering and details | All options/statuses, historical dates and valid student/course/request details | Pass |
| Rerun | Zero new inserts; no duplicates; edited status preserved | Pass |
| Existing data | Original financial records, requests and student balances unchanged | Pass |
| Invalid targets | Duplicate, malformed or missing student IDs rejected | Pass |

Browser tests were not repeated for this seed-only change; the staff UI was
already verified during the requirements 99–101 implementation. This verification
checks the new fixtures through the actual authenticated staff API and MongoDB.
