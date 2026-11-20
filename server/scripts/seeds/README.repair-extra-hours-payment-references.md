# Repair extra-hours payment references

This seed repairs duplicate transaction references used by extra-hours payment
attempts and financial records in the `devs1` database. It preserves the
payment status and keeps repaired references aligned with their matching charge
records and wallet debits when the relationship is unambiguous. It then creates
unique partial indexes for payment-attempt and financial-record references.

From `server`, inspect the proposed changes first:

```sh
node scripts/seeds/repairExtraHoursPaymentReferences.js
```

Apply the repair after reviewing the dry-run output:

```sh
node scripts/seeds/repairExtraHoursPaymentReferences.js --apply
```

The script refuses to connect to any database other than `devs1`. Applying the
repair requires a MongoDB replica set because the data changes are committed in
a transaction. It does not create, delete, or change extra-hours requests or
payment states.
