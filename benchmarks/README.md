# Paired Python repair benchmark

[Results](../README.md#can-studio-repair-a-failing-test) · [Original trials](qwen.jsonl) · [Compact trials](compact.jsonl) · [Tasks and target files](repair/tasks.json) · [Runner](run.py)

## Reproduce

From the project root with Docker Compose, run the following commands. The first two checks need no model. The report command checks task pairs, labeled paths, call counts and token sums before computing scores. The validation command reproduces each failure in the worker and checks the reference edits against all four tests.

```sh
docker compose up -d --build
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py --report /benchmarks/qwen.jsonl
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py --compact-only --report /benchmarks/compact.jsonl
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/validate.py
```

For a fresh run, [configure the model](../README.md#ask-ai) and recreate Studio with the new settings. The current paired run compares lexical and compact retrieval. It makes 40 model calls and sends fixture code and execution evidence to the configured provider. Use a provider that returns prompt and completion usage for both calls. Missing usage yields an unknown median. Use a UTF-8 shell for redirection.

```sh
docker compose up -d --build
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py > run.jsonl
```

Progress and scores go to stderr. Keep the new JSONL separate from the recorded run. The checked-in run used Qwen4-35B-A3B-Fable-5-Q8_0 served from Jupyter. Model sampling and serving configurations can change results.

To repeat only the 20-call compact follow-up, append `--compact-only` to the runner before redirection. The original paired run used revision `d6351f3`.

## What the model sees

Each directory is an independent Python project with three implementation files and a visible pytest file. The runner first checks that the reported case fails, the existing case passes and replay emits events. Only Python sources and the issue text enter the job. The target file, reference edit and two extra assertions in `holdout.txt` stay outside the model input.

Both arms use the same [LangGraph Repair loop](../api/harness/graph.py), failing test focus, test log, instructions, 6,000-byte source budget, one plan and one exact-edit patch. The runner alternates which arm runs first. Each attempt starts clean with no prior memory, retries or human intervention.

* **Lexical** ranks filenames and contents by issue words weighted by inverse document frequency. It supplies the first two implementation files and visible tests.
* **Original graph + trace** adds ranking bonuses for executed files, imports from executed files and error frames. It expands the seeds by one import hop in either direction and includes runtime frames from replaying the reported test. This can expose the third implementation file. The comparison measures those changes together.

## Scoring and interpretation

**Pass@1** counts a single patch only if visible verification succeeds and a fresh worker job passes all four named tests. Test edits are forbidden. Invalid patches count as failures. **Localization** compares the top-ranked implementation before generation with the seeded fault path. The second-ranked file or a neighbor may contain the fix. **Tokens** sum provider-reported input and output for both calls, including failed trials, before taking the median across tasks.

In the original paired comparison, the lexical run rejected an invalid, ambiguous or out-of-scope edit on leaderboard and failed visible checks on telemetry. The graph run passed both. Across all ten tasks, prompt usage rose from 10,399 to 19,968 tokens and completion usage rose from 2,345 to 2,559. The prompts account for most of the increase.

These small seeded defects exercise local reasoning. One paired run cannot establish reliability on large repositories, a benefit from persistent memory or the performance of the interactive Build supervisor. The report stores patch hashes and outcomes. To independently test generated patches, rerun inference.

## Compact retrieval and diagnosis

The [ranker](../api/harness/localization.py) adapts [Robertson and Zaragoza's BM25](https://doi.org/10.1561/1500000019). It removes top-level import lines before counting issue terms to reduce incidental matches in callers. For term frequency $f$, document frequency $n$, implementation count $N$, length $L$ and average length $A$, each distinct matched issue term contributes

$$
\log\left(1+\frac{N-n+0.5}{n+0.5}\right)
\frac{f(k_1+1)}{f+k_1(1-b+bL/A)}.
$$

Divide each document score by the highest score (or 1 if all are zero), then add 1 for a call, 1 for an error and 0.25 for a direct import from a called file. These additive weights are heuristics. Only the failing test is traced, so the ranker cannot estimate coverage differences between passing and failing tests.

[Calibration](calibrate.py) evaluates 12 combinations of $k_1$ (1.2, 0.6, 2) and $b$ (0.75, 0, 0.4, 1). Each fold maximizes top-one hits on nine projects, then mean reciprocal rank, then grid order. Every fold selected the existing defaults (1.2, 0.75). Held-out retrieval hit 5/10 with mean reciprocal rank 0.733. This sweep was separate from the Qwen run and used no model calls.

```sh
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/calibrate.py
```

Inspired by the staged localization and repair in [Agentless](https://arxiv.org/abs/2407.01489), the [planner](../api/harness/nodes.py) receives ordered distinct calls, assertion evidence, the issue and a source neighborhood. Its first line must name a selected implementation. The runner scores this diagnosis independently of the initial retrieval and patch. When the named file fits in full, the patch prompt reuses only that source, the issue and plan. An invalid diagnosis retains the wider source packet. Retries, HTTP captures and untraced jobs retain the broader prompt.

Across the ten compact trials Qwen used 5,438 prompt and 775 completion tokens. Five diagnoses corrected the first retrieval choice. Prompt changes, ranking and context compression were tested together. The same fixtures were already known during development, so these are exploratory results.
