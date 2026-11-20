# Repair extra-hours payment request IDs

Financial records now carry a unique `paymentRequestId` per charge, refund,
reversal, or deferred charge. The related `extraHoursRequest` ID remains the
same across records that belong to the same parent advising request.

From `server`, preview missing or duplicate payment IDs:

```sh
node scripts/seeds/repairExtraHoursPaymentRequestIds.js
```

After reviewing the changes, apply them and create the unique index:

```sh
node scripts/seeds/repairExtraHoursPaymentRequestIds.js --apply
```

This repair is restricted to `devs1` and requires a MongoDB replica set for its
transaction. It changes only the new payment request ID field.
