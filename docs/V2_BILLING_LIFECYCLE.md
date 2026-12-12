# Billing lifecycle

Single and Core leave the Billing container inactive when the installed CLI
positively establishes an empty financial footprint. The release must close
provider admission and new payments. PostgreSQL must report absence of merchant
accounts, orders, attempts, inbox history, financial movements, cases, refund
intents and retained databases in one read-only statement. Terminal attempts
and processed events retain the service. They carry no proof that the provider's
late-event, chargeback or reconciliation window ended. A query failure,
unfamiliar result or missing schema retains the service.

The database role, DSN file, network, backups and monitoring view stay in place.
There is no operator flag for bypassing the evidence. A retained process is a
guarded service and cannot reconcile a real provider in this release. The CLI
reports the difference between an inactive service, a retained financial
footprint, and unverified state. Activating a provider requires a separately
approved adapter and the corresponding scoped write grants. Retaining the
process does not grant those capabilities.

The existing mock adapter covers Active and Drain. Admission for creating a new
payment is checked separately from accepting a callback, durable inbox work
and status lookup. Both modes process existing obligations through the same
maintenance operations. Drain admission remains closed for new attempts.
Production has no trusted provider contract, account retirement record or
verified reconciliation window. None is inferred from the absence of PENDING
attempts.

The Compose default keeps Billing in the active monitoring profile so a
v2.4.1 launcher can safely start a new bundle before it replaces itself. The
next up with the installed launcher computes eligibility and reconciles the
container. That decision comes from live PostgreSQL and is not included in a
configuration revision or backup. Config apply, restart, recovery and restore
are evaluated in the same lifecycle. The presence of a retained database keeps
Billing active after restoration while reconciliation may still be necessary.
Rollback to a release without the profile restores its original always-on
behavior. Edge has no Billing component.
