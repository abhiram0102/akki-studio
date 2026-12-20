# Paired Python repair benchmark

[Results](../README.md#can-studio-repair-a-failing-test) · [Raw trials](qwen.jsonl) · [Tasks and target files](repair/tasks.json) · [Runner](run.py)

## Reproduce

From the project root with Docker Compose, run the following commands. The first two checks need no model. The report command checks task pairs, labeled paths, call counts and token sums before computing scores. The validation command reproduces each failure in the worker and checks the reference edits against all four tests.

```sh
docker compose up -d --build
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py --report /benchmarks/qwen.jsonl
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/validate.py
```

For a fresh run, [configure the model](../README.md#ask-ai) and recreate Studio with the new settings. This makes 40 model calls and sends fixture code and execution evidence to the configured provider. Use a provider that returns prompt and completion usage for both calls. Missing usage yields an unknown median. Use a UTF-8 shell for redirection.

```sh
docker compose up -d --build
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py > run.jsonl
```

Progress and scores go to stderr. Keep the new JSONL separate from the recorded run. The checked-in run used Qwen4-35B-A3B-Fable-5-Q8_0 served from Jupyter. Model sampling and serving configurations can change results.

## What the model sees

Each directory is an independent Python project with three implementation files and a visible pytest file. The runner first checks that the reported case fails, the existing case passes and replay emits events. Only Python sources and the issue text enter the job. The target file, reference edit and two extra assertions in `holdout.txt` stay outside the model input.

Both arms use the same [LangGraph Repair loop](../api/harness/graph.py), failing test focus, test log, instructions, 6,000-byte source budget, one plan and one exact-edit patch. The runner alternates which arm runs first. Each attempt starts clean with no prior memory, retries or human intervention.

* **Lexical** ranks filenames and contents by issue words weighted by inverse document frequency. It supplies the first two implementation files and visible tests.
* **Graph + trace** adds [ranking bonuses](../api/harness/localization.py) for executed files, imports from executed files and error frames. It expands the seeds by one import hop in either direction and includes runtime frames from replaying the reported test. This can expose the third implementation file. The comparison measures those changes together.

## Scoring and interpretation

**Pass@1** counts a single patch only if visible verification succeeds and a fresh worker job passes all four named tests. Test edits are forbidden. Invalid patches count as failures. **Localization** compares the top-ranked implementation before generation with the seeded fault path. The second-ranked file or a neighbor may contain the fix. **Tokens** sum provider-reported input and output for both calls, including failed trials, before taking the median across tasks.

The lexical run rejected an invalid, ambiguous or out-of-scope edit on leaderboard and failed visible checks on telemetry. The graph run passed both. Across all ten tasks, prompt usage rose from 10,399 to 19,968 tokens and completion usage rose from 2,345 to 2,559. The prompts account for most of the increase.

These small seeded defects exercise local reasoning. One paired run cannot establish reliability on large repositories, a benefit from persistent memory or the performance of the interactive Build supervisor. The report stores patch hashes and outcomes. To independently test generated patches, rerun inference.
