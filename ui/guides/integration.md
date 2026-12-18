# Service integration and resilience

## Topics
provider,third party,external api,payment,integrations,rate limit

## Checks
Specify the provider contract and version, authentication scope, timeout budget and retryable errors. Never retry an ambiguous non-idempotent write without reconciliation. Verify partial failures and stale data. Distinguish tests against a real provider from unavailable integration evidence.
