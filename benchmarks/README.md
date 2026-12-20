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

For a fresh run, [configure the model](../README.md#ask-ai) and recreate Studio with the new settings. The current paired run compares lexical retrieval with compact retrieval using differential execution and flow features. It makes 40 model calls and sends fixture code and execution evidence to the configured provider. Use a provider that returns prompt and completion usage for both calls. Missing usage yields an unknown median. Use a UTF-8 shell for redirection.

```sh
docker compose up -d --build
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py > run.jsonl
```

Progress and scores go to stderr. Keep the new JSONL separate from the recorded run. The checked-in run used Qwen4-35B-A3B-Fable-5-Q8_0 served from Jupyter. Model sampling and serving configurations can change results.

To run only the current 20-call differential follow-up, append `--compact-only` to the runner before redirection. The original compact-only comparison used revision `e43e0ca`. The original paired run used revision `d6351f3`.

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

Inspired by the staged localization and repair in [Agentless](https://arxiv.org/abs/2407.01489), the [planner](../api/harness/nodes.py) receives ordered distinct calls, assertion evidence, the issue and a source neighborhood. Its first line must name a selected implementation. The runner scores this diagnosis independently of the initial retrieval and patch. When the named file fits in full, the patch prompt reuses only that source, the issue and plan. An invalid diagnosis retains the wider source packet. Retries, HTTP captures and jobs lacking both replay and differential evidence retain the broader prompt.

Across the ten compact trials Qwen used 5,438 prompt and 775 completion tokens. Five diagnoses corrected the first retrieval choice. Prompt changes, ranking and context compression were tested together. The same fixtures were already known during development, so these are exploratory results.

## Differential execution

For a Python test focus without HTTP capture, the worker instruments the baseline pytest call phase on the test thread. It records distinct line hits per case. A negative line number records equal primitive numeric locals at a simple name-to-name comparison line. This is a boundary hint. It cannot establish that a short-circuited comparison ran. The worker never serializes the operands into coverage. Skips and setup failures contribute to neither group. Verification runs without instrumentation.

For each observation, let $f$ and $p$ count failing and passing tests that reached it, and $F$ count all failing tests. We use the [Ochiai coefficient from spectrum-based fault localization](https://haftomdesbele.wordpress.com/wp-content/uploads/2020/03/abreu-zoeteweij-gemund-2009-spectrum-based-multiple-fault-localization.pdf), $f/\sqrt{F(f+p)}$. Each file receives its maximum score. Ties keep the previous retrieval order for traced jobs. For large files, Repair starts with the definition containing the highest-scoring line and includes nearby definitions and up to two failing tests.

Only the peaks survive in the baseline checkpoint. Missing coverage, no passing or failing group, or worker collection limits disable the differential. The limits are 12,000 distinct hits across cases, 500,000 project line events and a 200,000-byte serialized spectrum budget. Pass `differential: false` in a Repair job to disable it.

The [line and boundary run](differential.jsonl) at revision `5c314d9` uses the same compact arm label as the earlier run. It consumed 6,157 tokens total, with 6/10 first-file hits. The four remaining misses were pagination, leaderboard, manifest and telemetry. Both visible tests reached the same observed lines and boundaries in these tasks. Recompute the summary with

```sh
docker compose exec -T -e PYTHONPATH=/app studio python /benchmarks/run.py --compact-only --report /benchmarks/differential.jsonl
```

## Fresh project slices

The [external runner](external.py) checks the original tests, inserts a single regression in an in-memory copy and requires both red and green cases. Each task receives one plan and one patch. It rechecks the same suite in a fresh job and compares the result with the original implementation. The model receives the issue and selected buggy source. Reference edits stay outside its prompts. These tasks were new to this benchmark. Prior model exposure to upstream code is unknown.

| Project | Selected files | Tests | Initially failed | Original top 1 | Differential top 1 | Exact repair | Tokens |
| --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| AKKI | 4 | 32 | 8 | Yes | Yes | Yes | 3,696 |
| Boltons | 5 | 49 | 2 | Yes | Yes | Yes | 3,311 |
| More Itertools | 4 | 33 | 2 | No | Yes | Yes | 913 |

These jobs have no standalone replay. The original ranking uses lexical retrieval. The new ranking uses Ochiai with BM25 tie-breaking. The table compares pre-model rankings on the same failures. Only the new pipeline generated patches. Test files and selected modules are a small search space. No additional hidden tests were used here. The full More Itertools recipe suite did not finish within the worker budget, so the run includes its first ten complete test classes. AKKI's private source and mutation are excluded from distribution.

To reproduce the two public slices, start Compose and configure the provider as above. Clone the sources outside the Studio build context. Review the [selected paths and mutations](public-cases.json) before running. Append `--check` for a model-free preflight.

```sh
git clone https://github.com/mahmoud/boltons.git ../eval-boltons
git -C ../eval-boltons checkout d31d821d56c8f7756af9c30a864077f2e5855321
git clone https://github.com/more-itertools/more-itertools.git ../eval-more
git -C ../eval-more checkout 38a26e64cb4527d8130cc1c64bb182cd3841946e
docker compose run --rm -T -e PYTHONPATH=/app -v "$PWD/../eval-boltons:/repos/boltons:ro" -v "$PWD/../eval-more:/repos/more-itertools:ro" studio python /benchmarks/external.py /benchmarks/public-cases.json
```

## Flow and predicate analysis

The [worker](../worker/flow.py) observes approximate local definition-to-use relationships, missing and zero values, branch transitions, boolean returns, repeated output elements, shared tuple prefixes and zero-valued inputs exposed to truth filters. Only line numbers and category labels enter the extra coverage report. The localizer scores distinct observations per test with the same Ochiai formula. It drops the extra features when a required test lacks a report. Each test has a 150,000-event observation limit and the suite has a 100,000-byte flow limit. The existing overall worker limits still apply.

These signals are hints. A line event cannot prove every expression on that line executed. Large objects, custom types, other threads and complex control flow can escape observation. The [slice builder](../api/harness/slices.py) uses function and method boundaries, direct callers, constants and failing test references. Prompt compression removes redundant hop labels and duplicate pytest assertion text. The feature tables stay local.

The [fixture run](flow.jsonl) newly localized leaderboard, manifest and telemetry. Pagination remains tied on observed execution evidence. The earlier [line-only comparison](differential.jsonl) and the new run used the same provider and two calls per task. The token count includes input and generated text. Across the original ten, median usage fell from 617.5 to 568 and total usage fell from 6,157 to 5,693.

## Historical regression protocol

[Before](history-before.jsonl) and [after](history-after.jsonl) are paired by project. The previous version was revision `5c314d9`. The [runner](history.py) checks the parent implementation against tests from the fixing commit, then checks the same tests with the upstream implementation. Only the parent source, issue description and regression tests enter the repair job. There is no artificial mutation. Each trial allows one plan and one patch. A successful patch must pass verification and an independent rerun with the same test IDs.

* AKKI used the real historical noisy-page discovery regression, with two implementation modules and two test files. Both failures remained after Qwen edited the correct file. The source, test content, patches and raw traces remain private.
* [Packaging](https://github.com/pypa/packaging/commit/8efde605cc2666f4ab75e028b578b395ba288401) covers self-inclusion through alternate group spellings.
* [Humanize](https://github.com/python-humanize/humanize/commit/ca892b368a535a79cc5e2181d052245b94fd6652) covers rounding carry for large numbers.

The public projects were new to this benchmark. AKKI was used previously, with a different defect. Training exposure is unknown. The same bugs were revisited during development, so the results are exploratory. A passing project suite does not prove equivalence to the upstream fix. The two public cases use their package sources and targeted test modules, excluding unrelated suites.

### Audit trail

Run `python benchmarks/compare.py` to check report pairing, provider usage arithmetic and summary metrics. Intermediate reports are included to expose regressions. The pilot shortened the planning instruction and lost exact-path diagnoses. The intermediate run restored path output. The slice run removed duplicate definitions but lost repair accuracy. The final prompt restored the original instruction and removed repeated assertions. In [the fallback run](history-fallback.jsonl), AKKI exceeded the initial 30,000-event per-test flow cap. After increasing it, all 26 cases contributed. The final historical report replaces only that row with [the cap rerun](history-cap.jsonl). The public suites and fixtures fit the original limit. Development runs are separate measurements, excluded from each reported single-run total.

### Reproduce the public historical cases

Use Python, Git and the configured Docker Compose project. The wheel build generates Humanize's version module from its parent checkout. Use a fresh output directory. The preflight needs no model. Remove `--check` to run Qwen with the configured provider.

```sh
git clone https://github.com/pypa/packaging.git ../eval-packaging
git clone https://github.com/python-humanize/humanize.git ../eval-humanize
git -C ../eval-humanize worktree add --detach ../eval-humanize-parent 'ca892b368a535a79cc5e2181d052245b94fd6652^'
python -m pip wheel --no-deps ../eval-humanize-parent -w ../eval-humanize-dist
python benchmarks/prepare_history.py --packaging ../eval-packaging --humanize ../eval-humanize --wheel ../eval-humanize-dist/humanize-*.whl --out ../studio-history-public
docker compose run --rm -T -e PYTHONPATH=/app -v "$PWD/../studio-history-public:/cases:ro" studio python /benchmarks/history.py /cases/packaging.json /cases/humanize.json --check
```

## Follow-up on two independent faults in AKKI

[Grouped Repair](../docs/grouped-repair.md) revisited the private AKKI case from the historical comparison. The [development log](multifault.jsonl) records every measured generation during this follow-up. The archived three-project comparison above stays frozen. A grouped run has one model call when retries are disabled, with its target selected locally. The history runner reports a null model diagnosis for this path and lists any local threshold checks separately. Compare the full patch with the application requirements before approving it, particularly if the patch changes thresholds.
