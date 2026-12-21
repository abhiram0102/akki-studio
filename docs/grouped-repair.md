# Repair several failures in one Python module

Studio can use one model request to repair distinct functions in the same file. Start with a reproducible pytest failure and keep passing tests in the suite. Those passing tests help Studio detect regressions.

## Use it in Studio

1. [Start Studio and configure a model](../README.md#ask-ai). After upgrading, run `docker compose up -d --build` to refresh the API, worker and browser assets.
2. Open a project containing the implementation, tests and dependencies that the worker can import. Select a function in the failing Python test file in the editor. Leave request evidence unset. For a test-only repair, use the editor without a replay selection.
3. Open **Ask AI → Repair**. Describe the expected behaviors and constraints. Choose **Repair with approval** and **Run sandbox checks**. Choose **Evaluate** to stop at verification without releasing a draft.
4. Inspect the plan. A grouped plan lists implementation functions with their failing pytest IDs. Check the proposed changes against the requirements, including any changed numerical cutoffs. Review the full worker output and missing tests.
5. **View local repair report** opens a read-only view of the latest saved checkpoint. It displays the proposed diff, failures cleared, remaining failures, local threshold checks and measured usage when available. The link only works against the Studio server holding that checkpoint. Anyone with access to that server and run ID may see source excerpts.
6. Return to the original workspace to approve or reject a verified patch. Approval applies it to the unchanged draft. Review and save the draft separately. Use **Delete local checkpoints** to remove the run and invalidate its report link.

## How the agent decides

The [LangGraph repair loop](../api/harness/graph.py) calls the [local planner](../api/harness/multifault.py) after reproduction and file ranking. The planner reads pytest call failures and the syntax trees of their test functions. It matches called names to top-level functions in the leading implementation file and groups tests with the same ordered list of targets.

The grouped path requires two to eight groups with at most eight matched names per group. It needs Python test coverage enabled, a resolvable call from each failure and enough room for the packet. Unresolvable calls, a single group or an oversized initial packet use the existing repair path. Aliases, dynamic dispatch, identical names from other modules, methods and several defects inside one function can defeat this heuristic. Distinct call sites alone cannot establish causal independence.

Each packet contains each target once, directly referenced constants and imports, and the failing test bodies. Local planning replaces the separate model planning request. When every target ends in a return statement, Qwen proposes replacements for those return sites keyed by function name. Otherwise it proposes complete function definitions. The latter path preserves original headers and docstrings. Tests, unrelated definitions and module-wide edits are outside this grouped edit scope.

The prompt has two domain heuristics developed on the AKKI case. For dictionary iteration with frequency signals it suggests comparing relative support and guarding empty inputs. For text splitting with language signals it suggests checking the fraction of alphabetic words. These suggestions may be unsuitable for other domains. No reference patch or expected implementation enters the prompt.

## Verification and retries

* The worker runs the entire selected suite. Grouped verification requires a green result and the original set of test IDs. A changed or missing test blocks approval.
* If the candidate fails, Studio may test up to three alternative cutoffs for a newly introduced comparison of a ratio with a fractional literal. It changes one threshold at a time, trying 0.5 and midpoints toward zero and one. Only a passing variant replaces the proposed diff. This costs worker time and can overfit visible tests. Never infer a business, policy or safety threshold from these checks alone.
* A partial patch may carry forward when it clears a failure without losing any previously passing test or changing test IDs. The next packet covers unresolved groups. Final verification still runs the entire suite. Repeated or invalid edits can stop the run.
* A model retry consumes more tokens. For a strict single attempt, set `max_retries` to 0 on `POST /api/protected/assistant/stream`. This bounds model attempts. It does not impose an exact token ceiling. The release measurement used that setting. Local verification can still run several times.

## Evidence from the AKKI regression

Both tests came from the historical upstream fix and ran against its parent source. The selected private project had two implementation modules and two test files. The task combined noisy boundary discovery and embedded non-prose content. Studio received the unchanged test files and the historical buggy source via its Repair streaming API. The final report was inspected in the built-in browser. The upstream implementation ran separately as a control.

| Measurement | Previous case | Grouped release run |
| --- | ---: | ---: |
| Passing tests | 24/26 | 26/26 |
| Model calls | 2 | 1 |
| Input tokens | 1,728 | 1,018 |
| Generated tokens | 152 | 170 |
| Total | 1,880 | 1,188 |

The release used Qwen4-35B-A3B-Fable-5-Q8_0. Its candidate needed one local threshold adjustment before all tests passed. The final diff stopped at human approval. Earlier development also produced one passing proposal without a local adjustment. Over all eleven runs the provider reported 14,030 tokens. See the [per-run ledger](../benchmarks/multifault.jsonl) and [earlier comparison](../benchmarks/history-after.jsonl). The private case was used during development. This is a regression result on one suite, with no claim of a success rate on unseen tasks.

## Check the implementation locally

Run these commands in a running Compose project. The worker integration tests exercise actual Python execution and verify that retained changes survive a second edit, a regressing patch is rejected, and a locally selected threshold appears in the final diff.

```sh
docker compose exec -T -e PYTHONPATH=/app studio python -m unittest test_multifault -v
docker compose exec -T -e PYTHONPATH=/app studio python -m unittest discover -s /app -v
npm test
```

The private source and raw diffs are excluded from the public repository. To evaluate additional projects, use the [historical benchmark protocol](../benchmarks/README.md#historical-regression-protocol) with a trusted local checkout. Report each model attempt and local verification separately.

## Compact filter repair

On the first grouped attempt Studio checks whether each function ends in a single-generator Python list, set or dictionary comprehension with exactly one guard. For supported exclusion tasks it sends the issue, numbered iteration expressions and short cues. The model returns one extra boolean condition per site. Studio parses each expression, checks its names, combines it with the original guard using logical AND and verifies the full suite. This can exclude false positives. It cannot recover filtered-out values or fix unrelated control flow. Ineligible groups retain the ordinary repair packet. A failed verification can use the broader packet on retry, increasing cost.

The frequency and language prompts were developed on this AKKI regression. They explicitly suggest comparing with the largest count and checking for a majority of alphabetic tokens. Other exclusion requests can use the existing guard as context. These hints can be inappropriate outside this domain. Inspect generated thresholds, language assumptions and repeated work inside loops before accepting a patch.

The same Qwen4-35B-A3B-Fable-5-Q8_0 service ran three development attempts followed by three repeat trials with model retries disabled. The first two attempts failed verification. All three final trials passed 26 tests with one model call each. Each used 141 input tokens and 44, 44 and 41 output tokens respectively. The median of 185 is 84.4% below the previous grouped run and 90.2% below the earlier 1,880-token run. All six attempts together used 1,184 tokens. These repeated measurements cover one historical case. They do not establish average savings across projects or other Studio modes. [Full ledger](../benchmarks/compact-filters.jsonl)
