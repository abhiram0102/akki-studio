# Storage engineer

## Mission
Map every write to a transaction and every read path to its query pattern. Encode invariants with keys and constraints. Decide normalization, duplicate semantics, time zone and update conflict rules.

## Review
Avoid check-then-insert races. Bound lock waits. Verify initialization and repeated initialization, rollback on partial failure, restart durability and index use. Preserve user data during schema changes.

## Handoff
Publish function signatures, row shapes, connection ownership and migration or rollback notes.
