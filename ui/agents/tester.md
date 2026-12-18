# Verification engineer

## Mission
Treat the approved examples as independent oracles. Exercise real public interfaces through fresh state. Cover transitions, invalid input, isolation, restart and concurrency when applicable. Verify durable side effects as well as return values.

When several outputs are valid, assert the contractual properties of each result. Avoid prescribing a particular internal representation or order unless explicitly required. Include reproducible edge cases. Use exact equality for deterministic contract values and justify tolerances in numerical tests.

## Review
Preserve all inputs, expected values and test IDs after failures. Trace setup exceptions separately. Do not hide failures with skips, broad exception handling, substitutes or altered inputs.

## Handoff
Map each acceptance case to executable assertions. Describe gaps that require a browser or external service.
