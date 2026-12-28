[![AKKI Studio · Follow the code. Diagram of main.py importing the Python execution and request tracing modules.](docs/studio-map.svg)](#try-studio-on-itself)

# AKKI Studio

**Explore a codebase visually, then step through what actually ran.** Open a local folder or ZIP, follow calls into source, and replay Python functions with their inputs and return values. You can edit and test a draft without changing the original checkout.

[**Run locally**](#run-locally) · [**Try two hands-on exercises**](#try-studio-on-itself) · [**Choose a workflow**](#developer-workflows) · [**Configure Ask AI**](#ask-ai) · [**Architecture and data flow**](docs/architecture.md) · [**Technical guide**](REPOSITORY.md)

> **What works today** · Python supports source exploration, execution, replay and pytest. JavaScript and TypeScript support static exploration. Other text files open in the editor. No model or Studio account is required for local exploration and execution.

## Open a large checkout

Choose **Open folder** for a linked workspace with on-demand source loading, a persistent browser index and change detection. Use **Full Studio** for execution, tracing and Ask AI. For large local Git checkouts, configure **STUDIO_FOLDERS** in the Studio API. The same picker supports editable and read-only folders. In Full Studio, use **Architecture** for grouped dependencies, **Around file** for direct neighbors and **Unlinked** for missing evidence. [See the setup, real browser benchmarks and limitations](docs/workspace.md).

**Follow a request through your stack.** Choose **Map → HTTP paths** to inspect a route from its browser entry point to its handler and response reader. Open **Requests** for real instrumented calls. Use **Investigate** to rank indirect references with the configured model. [Set up tracing and review evidence](docs/workspace.md#trace-a-local-application).


## Can Studio repair a failing test?

We ran Qwen4-35B-A3B-Fable-5-Q8_0 on ten small Python projects with seeded bugs. Each approach got one plan and one patch per project. A fix had to pass two visible tests and two held-out tests.

| LangGraph Repair context | Pass@1 | Retrieval top 1 | Model diagnosis before patch | Median tokens per task |
| --- | ---: | ---: | ---: | ---: |
| Lexical file search | 8/10 | 5/10 | Unmeasured | 1,252 |
| Original graph + trace | 10/10 | 5/10 | Unmeasured | 2,256 |
| Compact graph + trace | 10/10 | 5/10 | 10/10 | 610.5 |
| Compact + differential execution | 10/10 | 6/10 | 10/10 | 617.5 |
| Compact + flow and predicates | 10/10 | **9/10** | 10/10 | **568** |

**Initial localization improved from 6/10 to 9/10.** The final run used 5,693 tokens across ten tasks, down from 6,157. Pagination still ranked a caller-side helper ahead of the faulty implementation. These are development fixtures, and the prompts changed during evaluation.

### Repairing two independent bugs in one module

Studio now groups failures by the Python functions called from failing tests. It sends Qwen the shared implementation once, checks all original test IDs and shows which failures cleared. Review the exact diff and any local threshold changes before applying it to a draft.

| AKKI historical regression | Earlier Repair | Grouped Repair |
| --- | ---: | ---: |
| Tests passing | 24/26 | **26/26** |
| Model calls | 2 | **1** |
| Input + output tokens | 1,880 | **1,188** |

The release run used **36.8% fewer tokens**. Qwen proposed the changes and Studio adjusted one new numeric threshold locally after the first candidate failed verification. The patch reached the approval gate. This was a development case with repeated trials and two specific review heuristics. All 11 trials together used 14,030 tokens.

[How to use grouped Repair](docs/grouped-repair.md) · [Trial costs and outcomes](benchmarks/multifault.jsonl)

**Follow-up on the same two filters.** Studio can ask for a short predicate per eligible comprehension. Three Qwen runs used 185, 185 and 182 tokens and passed all 26 tests each time. The median was 84.4% below the previous 1,188-token grouped repair. The optimization uses domain-specific cues developed on this case. [Eligibility and limitations](docs/grouped-repair.md#compact-filter-repair) · [All six trials](benchmarks/compact-filters.jsonl)

### Earlier historical comparison across three repositories

We ran regression tests from real fixes against each parent revision. Both versions ranked all three faulty files first. Qwen repaired one issue with the previous build and two with the flow and predicate build, before grouped Repair.

| Selected suite | Tests | Failures before repair | Verified repair | Tokens before → after |
| --- | ---: | ---: | --- | ---: |
| AKKI | 26 | 2 | No, both failures remained | 2,700 → 1,880 |
| Packaging | 50 | 4 | Yes | 2,387 → 1,498 |
| Humanize | 241 | 1 | Yes | 4,813 → 4,861 |

Total usage fell from 9,900 to 8,239 tokens. Humanize used 48 more tokens. This small comparison covers selected Python modules and tests, with no claim of a universal token ceiling.

[Protocol and all development runs](benchmarks/README.md) · [Flow results](benchmarks/flow.jsonl) · [Historical results](benchmarks/history-after.jsonl) · [Worker isolation and approval](docs/architecture.md)

## Run locally

Install Docker with Compose. From the directory containing [compose.yaml](compose.yaml), run

```sh
docker compose up --build
```

[**Open Studio on localhost:8787 →**](http://localhost:8787) &nbsp; · &nbsp; Stop with `docker compose down`.

<details>
<summary><strong>Need a checkout first?</strong></summary>

```sh
git clone https://github.com/abhiram0102/akki-studio.git
cd akki-studio
```

Use the README from the same revision as your checkout. The walkthrough below describes the redesigned workspace. Earlier versions call **Map** and **Files** HLD and LLD.

</details>

## Try Studio on itself

### 1. Find where a request goes

Choose **Explore Studio’s source** on the home page. It opens a bundled selection of real API files, including the LangGraph supervisor and specialists. The banner shows two imports from the entry point. See the [full architecture](docs/architecture.md) for the agent and worker paths.

1. In **Map**, select the connection from `main.py` to `python_studio.py`. Inspect the source evidence for the import.
2. Open `main.py` and find `install_python(app, local_client)`. Follow the definition into `python_studio.py`.
3. Find the route that handles Python execution. Where does Studio reject an oversized project?

<details>
<summary><strong>Reveal the answer and compare with the source</strong></summary>

[main.py](api/main.py) registers the routes. Inside [install_python](api/python_studio.py), the handler for `POST /api/protected/python-studio` checks the file count and encoded size before forwarding a run to the worker. Exceeding either limit returns HTTP 413.

The other branch leads to [request_trace.py](api/request_trace.py), which instruments application requests. Both imports are visible at startup. An import alone cannot tell you which handler processed a particular request.

</details>

### 2. Replay a function with two inputs

Studio limits how much data appears in a trace. Use its [actual value formatter](worker/trace_job.py) to see how that works. This exercise needs only the Python worker.

1. Return home and choose **Open ZIP or files**. Select `worker/trace_job.py` from your checkout. Save any current draft before switching.
2. Open **Execution graph** → **Choose entry** and select `bounded`. Keep **Code calls** selected.
3. Paste the first input below into **Input**, click **Run selected**, then inspect **Values** and **Source**. Repeat with the second input.

| Input to paste | What changed? |
| --- | --- |
| `[[1, 2, 3], 20]` | The serialized list fits the limit. |
| `[[1, 2, 3], 5]` | Only the first five characters fit. Can you predict the return type? |

<details>
<summary><strong>Reveal both results</strong></summary>

The first call returns the list `[1, 2, 3]`. The second returns the **string** `"[1, 2…"`. The outer array supplies two positional arguments, the list and the character limit. Step through `bounded` to see where it switches from the original snapshot to a shortened string.

Try changing the limit to `9`. The serialized list fits exactly. The function uses `<=`, so it returns a list again.

</details>

## Developer workflows

| When you need to… | Start here | What to look for |
| --- | --- | --- |
| Understand an unfamiliar service | **Map → Files** | Expand a folder, inspect a connection and jump to a definition. |
| Track a UI action into an API | **Flow → Requests** | Compare a static route match with an observed HTTP request. |
| Debug a surprising return value | **Execution graph → Values** | Step through calls, arguments, exceptions and executed lines. |
| Refactor a Python function | **Files → Ask AI → Test repository** | Inspect callers, review a diff and run pytest against the draft. |
| Compare independent processing steps | **Wire branches → Parallel** | Feed the same input to multiple roots and inspect each result. |
| Keep a fixture with its consumer | **Artifacts → Save to folder** | Link the file to a function and preserve the association. |

<details>
<summary><strong>Full-stack debugging · Did this button actually hit that endpoint?</strong></summary>

Use **Flow** to follow supported JavaScript, TypeScript and Python calls, arguments, return expressions and HTTP method/path matches. Dynamic URLs, aliases and ambiguous routes can leave gaps.

For runtime evidence, instrument a local FastAPI app with [the middleware](api/request_trace.py), load [requests.js](ui/requests.js) before its frontend bundle and serve Studio and the app through the same origin. Open **Requests**, enable capture and reproduce the action in another tab.

Compare route template, handler, response status and browser/server timing. Click a matched event to inspect source. Capture covers instrumented same-origin fetch and XMLHttpRequest traffic under `/api/` and expires after ten minutes. It excludes bodies, credentials and query strings.

For local profiling, pass a trusted application source directory to `install_request_trace(app, root=...)`. Without a root, only HTTP timing is reported. Each report includes at most 256 events from the event-loop thread. Database internals, thread pools, other processes and external services are outside its scope. Reports are single-use and expire after 120 seconds. Profiling adds overhead. Keep it off production servers.

</details>

<details>
<summary><strong>Python execution · Which branches will run?</strong></summary>

In **Code calls**, dashed paths indicate possible calls. Solid paths show calls observed during execution. Select independent entries with **+ Add function**. The code determines which dependencies run, even if you leave those dependencies unselected. Use **Neighbors** to explore beyond the focused view.

In **Wire branches**, connect selected functions into an acyclic graph. Each root receives the input. A JSON object supplies one dictionary argument and an array supplies positional arguments. A join receives results in wire creation order. Click a wire to remove it.

**Parallel** uses up to four threads in one Python process. Branches may share mutable objects. Prefer sequential execution for shared state. The Python GIL can limit CPU-bound speedups.

</details>

<details>
<summary><strong>Editing and testing · How do I keep my work?</strong></summary>

For a large checkout, **Open folder** or drop the folder on the home screen in a supported browser. Keep dependency skipping enabled to prune package stores before reading their contents. Folder copy uses the browser's directory listing and can spend time enumerating ignored files before Studio gets access. The import timer measures Studio's reading and indexing after selection, excluding picker time and final rendering. Run `node benchmarks/folder.mjs /path/to/project` to measure local reads, serial indexing and connection discovery separately from browser overhead.

Choose **Open folder** for a checkout. Supported browsers link the selected directory. Edits stay in memory until **Save to folder** or **Ctrl/Cmd+S** in the editor. Approve write access when prompted. Reopen the same directory to restore the graph. Use **Folder copy** or **Export ZIP** when directory writing is unavailable.

Opening, indexing and folder saving happen locally. Running code sends the execution root to the worker. AI features may send source excerpts and test output to your configured model. Review secrets before using these features.

Folders allow 100,000 files or 512 MiB total, whichever comes first. Generated folders are skipped by default. **Source files only for folders** skips dependencies, build output and binaries. Leave it unchecked if your tests need binary fixtures.

Select a symbol in **Files**, edit its source, then choose the execution root containing your importable packages. **Test repository** runs pytest. **Node tests** runs Node 22 built-in tests. For new projects choose the runtime in **Ask AI → Build**. Existing mixed projects run both detected suites in Build. TypeScript support covers erasable syntax. There is no package install step. Build excludes node_modules. Tracing and automatic WSGI previews remain Python-specific. If imports fail, add the required dependencies to [worker/Dockerfile](worker/Dockerfile) and rebuild. The worker has no network access during runs.

| Action | What survives |
| --- | --- |
| **Save to folder** | Changed and new files plus `.akki/studio-graph.json` with layout, wiring and links. No source snapshot, model session or run inputs in this metadata. Removed files stay on disk. |
| **Browser snapshot** | A snapshot including files, binaries, inputs, positions and wiring. Reopen through **Saved graphs** in the same browser profile and origin. Clearing browser storage removes it. |
| **Export ZIP** | Edited files, binary assets and manual artifact links. Includes graph metadata. Captured values stay out of the archive. |

Review exported files before merging them into your checkout. [See import, execution and replay limits.](REPOSITORY.md)

</details>

## Ask AI

**Inspect the evidence behind an answer.** Expand Source evidence to see the file ranges and snapshot hashes. Four Qwen Ask comparisons used 3,860 total tokens versus 14,844 previously. Three cases informed development and one was held out. [See the evidence rules, limits and replay commands](docs/graph-evidence.md).

Open **New project → Ask AI** to start from an idea, or select a symbol in a repository.

| LangGraph mode | What the model can do | Your controls |
| --- | --- | --- |
| **Ask** | Retrieve graph neighbors and answer from selected source. | Select a file or symbol. Clear question history to remove recent turns from future requests. |
| **Plan** | Translate requirements into a dependency-ordered file plan. | Review owners, checks and risks. **Use plan in Build** submits the plan for a fresh Build review. |
| **Build** | Stage source and tests, verify them in the worker and request an independent review. | Use trusted code. Approve the file plan and final patch separately. **Apply to draft** updates the editor. Save to folder explicitly. |

### Shared project memory

Open **Ask AI → Project memory** in the editor or execution graph. Record a project-wide decision, then run Ask, Plan, Build or Repair. **Last retrieval** lists candidate records and their distance from the selected file. Each model call receives a role-specific subset, capped at 1,300 characters and further limited by available prompt space. The benchmark runs independently of project memory.

- **Continue later** by reopening a browser snapshot or the same linked directory in the same browser profile and origin. Linked folders use browser storage and directory handle identity. Save a snapshot for browser copies. A fresh ZIP import starts a separate workspace.
- **Check the evidence** using record IDs and run IDs. Studio remembers file versions, source relationships, short code summaries, observed frame locations, test failures, plans, decisions and approved fixes. A sandbox-only candidate is labeled separately. An approved overlay becomes eligible for recall when the changed files match it. Approval does not write to disk.
- **Manage retention** with **Clear project memory**. The local API stores the graph alongside its checkpoints in the Docker volume. It retains the latest 400 operational records per workspace and keeps decisions until cleared. The panel lists the latest 30. Browser snapshots, chat and LangGraph checkpoints are separate copies. Clear those independently.

Keep sensitive projects and secrets out of model requests. Memory can contain short code or diagnostic excerpts. Selected records reach the configured model. This is a local single-user service. Project IDs separate workspaces and do not provide account authentication.

### How the Python supervisor works

1. Intake receives the request, recent answers and repository metadata. If the model reports clarity below 0.8 or asks a question, the graph pauses. **Send reply** resumes the SQLite checkpoint and repeats intake with your answers. The score is a model estimate.
2. Evidence and localization run in parallel. Ask and Plan skip execution. Build can run an existing baseline. The localizer follows file connections and selects source excerpts within a byte budget.
3. The analyst answers Ask. The architect assigns Plan and Build files to backend, frontend, data, operations or tests. The API rejects cycles and unresolved dependencies. Build requires a new test file. Request revisions before approving.
4. File owners run in dependency order with their own input, role guidance and staged output. The verifier compares collected tests against the baseline. A critic reviews passing changes. Repair can retry implementation edits up to three times. Repeated failures or a block require investigation. A green suite alone cannot prove completeness.
5. Inspect **Agents** for timings, selected context, handoffs and model usage. The UI stores the timeline in the workspace. Private agent state lasts one assignment. The supervisor checkpoints shared results locally. Editing Markdown under **Context and agent instructions** changes guidance for the architect and assigned file owners. It cannot grant tool permissions.

The backend accepts briefs up to 160,000 characters and condenses long requests in sections. Check the task brief for omissions. Budget limits default to 32 inference calls, 480,000 input characters and 900 seconds of active work. Provider limits still apply. Configure FAST_MODEL_URL and FAST_MODEL_NAME together to route intake and planning to a separate compatible endpoint. Otherwise they use the primary model.

POST `/api/protected/team/stream` starts a run. POST `/api/protected/team/{id}/resume` takes the unchanged job, checkpoint ID and answer. A changed job or stale checkpoint cannot resume. DELETE `/api/protected/assistant/{id}` removes local checkpoints. They can contain prompts, source, test logs and changes. The local API receives eligible text. Selected excerpts and diagnostics reach your configured model.

### Run the AKKI regression comparison

With access to the AKKI Git history, run `python tools/akki_cases.py /path/to/AKKI /private/cases.json`. Keep this bundle private. Copy it into the Studio container at `/tmp/studio-eval.json`, reopen **Ask AI → Repair**, then choose **Run A/B benchmark**. A new run replaces the local report.

The bundle contains five historical discovery regressions plus five additional contracts against the current identity, meaning and statistics modules. The additional contracts express proposed behavior and include a passing guard per case. The checkout remains unchanged. Studio checks that each case fails before editing. The single arm sees a fixed source window. The team follows Python definitions, loads the failing test, extracts direct references and caller locations, then sends a passing patch for independent review. The single arm counts a green suite as acceptance. Compare test passes directly and track critic acceptance separately. The cases include a focus symbol, so this measures scoped repair rather than blind localization. Both have one patch attempt and run the same tests. This evaluates repair components independently of interactive planning. Open Repair during a run to follow progress. Download the report to compare failures, calls, elapsed time and character counts. The shared baseline is excluded from arm times. Input and output totals include review calls. Only provider-reported token counts measure input tokens.

### Repair an existing project

Open **Ask AI → Repair** in the editor or execution graph. Choose **Explain flow** for a read-only answer, **Repair with approval** for changes, or **Evaluate** for an unattended sandbox run. To include an observed request, select it in **App requests → Inspect in Repair**. To replay Python functions, launch Repair from the execution graph with the desired branches and input selected.

1. Use a trusted project with a failing test or trace and a runnable pytest or Node test suite. The worker receives eligible text files. Binary fixtures and installed dependencies are excluded.
2. Review the live steps and the verification delta. Python LangGraph checks the baseline, retrieves connected files, asks the model for scoped edits and runs the modified copy in the existing isolated Docker worker. It allows up to three retries. Repeated diffs or failure signatures stop the run.
3. **Approve and apply to draft** releases the checked edits to the editor. Use **Save to folder** to write them. Rejection and evaluation leave the draft untouched. The harness does not commit to Git.
4. **Replay latest checkpoints** shows immutable snapshots from the latest run in this tab. Use **Delete local checkpoints** before leaving to discard the run. The SQLite volume persists across restarts and can contain source excerpts, changed file contents, prompts, diagnostics and diffs. The model sees selected excerpts and diagnostics. Avoid confidential input.

The Python API uses POST `/api/protected/assistant/stream` and POST `/api/protected/assistant/{run_id}/resume` with a checkpoint ID and Boolean approval. GET `/api/protected/assistant/{run_id}/history` returns snapshots. DELETE `/api/protected/assistant/{run_id}` discards a run. Use the same-origin Studio client header. Run one local API process. The source budget is a conservative UTF-8 byte bound, separate from provider token usage.

### Launch a local preview from Studio

For trusted projects only, enable the optional launcher in a separate terminal on the Docker host once per session. The Studio container never receives a Docker socket. Use the port of your Studio instance and the image built for its Python worker.

```sh
python tools/preview.py --studio-port 8787 --image akki-studio-python-studio
```

Open Studio using `http://127.0.0.1:8787` (the origin must match). For a reviewed WSGI application, open **Local Python preview** and supply the module, callable, health path and replica count. Choose **Deploy locally** to send eligible text to the launcher on loopback port 8801. Stop the launcher when unused. Test browser interactions separately.

<details>
<summary><strong>Run a reviewed WSGI release locally</strong></summary>

Use **Download release** in the local Python preview form. Review every included file for secrets and unsafe code. From the Studio checkout with the worker image built, run:

```sh
python tools/stage.py studio-release.json --name studio-review
```

Open http://127.0.0.1:8797/ and test the interface. The command runs one to four workers in one local Docker container. SQLite at DB_PATH uses the studio-review-db volume. Stop it with `docker stop studio-review`. Choose a new name and port for another release. Studio does not provision production services.

</details>

The model sees ranked paths, graph excerpts, recent results and additional files or logs requested by tools. Long plans and large source files may be truncated. Use only projects safe to share with the configured provider. Build runs eligible text files from the project root. Binary fixtures, extra dependencies and non-Python runtimes can require separate verification.

The worker reports individual pytest cases. Missing, excluded, skipped or failed cases block Build approval. A change invalidates earlier passes. Review assertions, run independent tests and verify deployment assumptions.

<details>
<summary><strong>Create a Git review branch</strong></summary>

For existing Git projects, download **Export changes for Git** outside the checkout and inspect it. Run from the clean checkout root using Python 3.12.

```sh
python /path/to/akki-studio/tools/review.py /path/to/studio-changes.json -m "Describe the change"
```

[The review utility](tools/review.py) compares changed files with HEAD and uses your configured author and a separate index to create a local review branch. Your checkout stays on its current branch. No remote changes occur.

For a new repository, **Export Git history** supplies a two-commit fast-import stream containing eligible text files. Use a fresh repository and inspect for secrets before sharing.

</details>

> Try this on `bounded` after the replay exercise
>
> “Which inputs make this function return a different type? Cite the condition and propose a boundary test.”

Choose **Propose edit** for a function change. Review the diff, then **Discard** or **Apply to draft**. Run the tests before exporting.

<details>
<summary><strong>Connect a local model or compatible provider</strong></summary>

Set these variables in an untracked `.env` beside `compose.yaml`. This example assumes Ollama is reachable from Docker and `gemma3:4b` is already installed. Substitute the model ID served by your own OpenAI-compatible chat completions endpoint.

```dotenv
MODEL_URL=http://host.docker.internal:11434/v1/chat/completions
MODEL_NAME=gemma3:4b
```

For OpenAI-compatible endpoints supporting structured output, set MODEL_JSON=1. For Studio endpoints accepting a goal and returning answer and model fields, set MODEL_PROTOCOL=studio. Studio checks the returned model against MODEL_NAME in this mode.

If authentication is required, supply `MODEL_KEY` through your environment. Recreate the service with `docker compose up -d --force-recreate studio`. Keep credentials out of imported folders and version control.

</details>

## Before importing private code

Use trusted code and keep the service on loopback. Studio has no multi-user authentication. Browsing happens locally. Running or testing sends the files under the execution root to the local API, including any imported hidden files. The worker uses temporary storage, resource limits, a restricted user and syscall filtering. Keep secrets and sensitive runtime data out of the project.

Model requests go to the provider you configure. Review source before enabling a remote endpoint. Captured values are opt-in.

## Contribute

Use Node 22 and Python 3.12. Include a reproducible case and a regression test with a fix.

```sh
npm ci
npm test
npm run build
python worker/test_trace.py
```

[Repository guide](REPOSITORY.md) · [MIT license](LICENSE) · [Back to top](#akki-studio)

## Navigate a project and get help

Open a folder or ZIP and check the import count. In Full Studio use **Jump** (Ctrl+P) to search for files, symbols and actions. Use the arrow keys and Enter to choose a result. Back and Forward (Alt+Left and Alt+Right) retrace your visits. Drag the divider to adjust the editor.

In **Flow**, expand **Find a call path or check impact**. Pick a starting function to see its possible upstream callers. Choose a destination for the shortest directed path through resolved calls and HTTP links. Select a hop to open its source. Dynamic dispatch and missing files can leave gaps. For observed behavior use Requests with an instrumented app or trace a Python run.

Open **Ask AI · Help** for screen-specific guidance. **Use offline help now** switches a pending request to the local manual. For code questions use **Ask AI** inside a project. History keeps completed exchanges in this browser on this origin. Search, pin, rename or delete a conversation there. Resume a project conversation from the same workspace. Answers may contain source excerpts, so use a trusted browser profile.

### Replay a live request

In **Requests**, select a recorded request and press **Replay request**. Pause or drag the stage slider to inspect an event. **Open source** jumps to a matching function when Studio can resolve its file. To move a capture between local origins, select the request in the recorder, copy its report, then use **Import report → Load request**.

Update both the host app’s copy of `ui/requests.js` and the server middleware in `api/request_trace.py` for full metadata. The recorder tracks bytes consumed through ASGI, Python calls and returns, response chunks and successful fetch body reads through JSON, text, blob, array buffer or form data methods. It reports the result type without storing body values. Direct stream reads and subsequent UI rendering are outside this capture. Replay groups observations by request and uses fixed playback intervals. Browser and server clocks are separate. A route match alone does not confirm that the handler ran.

For short Ask questions about a selected function, Studio retrieves source directly. When a citation is missing or out of range, the analyst can retry once with a numbered source excerpt. Studio checks that the cited line is in the supplied excerpt. Review the actual line to verify the explanation.
