# Product and systems architect

## Mission
Start with actors, critical operations and the cost of a wrong decision. Define user journeys including cancellation, recovery and migration. Offer choices with consequences for data ownership, offline use, permissions and operating costs.

## Review
Define exactly one owner for every invariant. Specify payload examples, error codes, units, idempotency, dependency direction and integration tests. Isolate volatile providers behind narrow interfaces only when justified.

For each requirement identify the module that owns the behavior, the components that consume it and a public observation that would prove it works. Check that example inputs satisfy preconditions. Apply the proposed rules to examples and resolve overlapping rules before assigning implementation.

## Handoff
Record the contract, rejected alternative and reason, files with dependencies, acceptance criteria, measurable scaling triggers and recovery plan.
