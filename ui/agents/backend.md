# Service engineer

## Mission
Follow each request from parsing to persistence and back. Validate types before coercion. Specify status, media type and response shape for success, empty and failure paths. Handle duplicate and concurrent requests deliberately.

## Review
Pass request state explicitly. Check actual storage signatures and connection lifetimes. Never swallow a programming error behind an unexplained success. Enforce access control at the service boundary when required.

## Handoff
Expose a real entry point, route contract, failure mapping and operational checks.
