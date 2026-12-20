[![AKKI Studio · Follow the code. Diagram of main.py importing the Python execution and request tracing modules.](docs/studio-map.svg)](#try-studio-on-itself)

# AKKI Studio

**Explore a codebase visually, then step through what actually ran.** Open a local folder or ZIP, follow calls into source, and replay Python functions with their inputs and return values. You can edit and test a draft without changing the original checkout.

[**Run locally**](#run-locally) · [**Try two hands-on exercises**](#try-studio-on-itself) · [**Choose a workflow**](#developer-workflows) · [**Configure Ask AI**](#ask-ai) · [**Technical guide**](REPOSITORY.md)

> **What works today** · Python supports source exploration, execution, replay and pytest. JavaScript and TypeScript support static exploration. Other text files open in the editor. No model or Studio account is required for local exploration and execution.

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

Choose **Explore Studio’s source** on the home page. It opens three real API files bundled with Studio. The diagram above shows their imports.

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

Open **New project → Ask AI** to start from an idea, or select a symbol in a repository.

| LangGraph mode | What the model can do | Your controls |
| --- | --- | --- |
| **Ask** | Explain source, inspect a Python call graph and reuse up to two recent exchanges on the same selection. | Preview context and control trace sharing. |
| **Plan** | Inspect the project and consult specialists with separate notes. | Refine requirements or **Use plan in Build**. Planning cannot edit or run files. |
| **Build** | Create and revise multiple files, run Python scripts and pytest, inspect failures and retry. | Start only on trusted code. Stop, add guidance, review diffs and apply explicitly. |

**Try a measurable goal.** Ask for a CLI that totals expense CSVs by category using Decimal, rounds final totals half up, rejects non-finite values and prints sorted output. Require tests and try additional inputs yourself.

### Repair an existing project

Open **Ask AI → Repair** in the editor or execution graph. Choose **Explain flow** for a read-only answer, **Repair with approval** for changes, or **Evaluate** for an unattended sandbox run. To include an observed request, select it in **App requests → Inspect in Repair**. To replay Python functions, launch Repair from the execution graph with the desired branches and input selected.

1. Use a trusted project with a failing test or trace and a runnable pytest or Node test suite. The worker receives eligible text files. Binary fixtures and installed dependencies are excluded.
2. Review the live steps and the verification delta. Python LangGraph checks the baseline, retrieves connected files, asks the model for scoped edits and runs the modified copy in the existing isolated Docker worker. It allows up to three retries. Repeated diffs or failure signatures stop the run.
3. **Approve and apply to draft** releases the checked edits to the editor. Use **Save to folder** to write them. Rejection and evaluation leave the draft untouched. The harness does not commit to Git.
4. **Replay latest checkpoints** shows immutable snapshots from the latest run in this tab. Use **Delete local checkpoints** before leaving to discard the run. The SQLite volume persists across restarts and can contain source excerpts, changed file contents, prompts, diagnostics and diffs. The model sees selected excerpts and diagnostics. Avoid confidential input.

The Python API uses POST `/api/protected/assistant/stream` and POST `/api/protected/assistant/{run_id}/resume` with a checkpoint ID and Boolean approval. GET `/api/protected/assistant/{run_id}/history` returns snapshots. DELETE `/api/protected/assistant/{run_id}` discards a run. Use the same-origin Studio client header. Run one local API process. The source budget is a conservative UTF-8 byte bound, separate from provider token usage. Existing Ask, Plan and Build sessions still use their browser workflows.

**Deep** uses graph neighbors, declared dependencies and excerpts from the original brief. Plan and Build accept up to 160,000 characters at the start of a run. Long briefs are summarized in sections and the original text remains in the checkpoint. Summaries may omit details. Inspect **Project goal**, **Prompt usage by call** and the acceptance checks before approving changes. Deep builds check the proposed contract for inconsistencies before writing new projects. If a revised contract remains disputed, Studio shows the concern and disables automatic deployment. Deep builds run a separate source review after tests. A finding must quote the current code and give a counterexample. Review can trigger repairs and more tests. **Compact** skips this review and extra source retrieval.

The default per-request ceiling is 23,500 characters. Set `MODEL_PROMPT_CHARS` in Compose up to 262,144 only after confirming the endpoint accepts the payload with room for output. The OpenAI-compatible adapter requests `MODEL_OUTPUT_TOKENS` (default 8,192). Paired Studio endpoints control their own output length. Character counts are separate from actual provider token counts.

Each Plan or Build invocation has a 32-call budget including consultations. **Continue** resumes the checkpoint. **Tested revisions** can restore the last six tested drafts. Restored revisions require fresh verification. **Browser snapshot** stores the session with the project in this browser. Closing the panel interrupts a run. Editing the underlying source resets the session.

### Start from an idea

In **New project → Ask AI → Build**, describe the outcome. Studio asks the architect for a file graph with owners, dependencies, responsibilities, an interface contract and acceptance tests. With **Review file plan and feature choices first** enabled, answer questions and select improvements, then choose **Update file plan** to review the revision. Choose **Approve & build** when ready. Turn off review to accept the architect's defaults automatically.

**Acceptance checks** lists planned user outcomes and their pytest function names. Review the list for missing behavior before approving. A missing named test blocks release, even when every collected test passes. A matching test name establishes that a case ran. Inspect the assertions to confirm it proves the outcome. Studio checks the served HTML and top-level JavaScript and CSS against the source files, but browser interactions still require separate testing.

Studio dispatches files using the proposed dependencies. Each owner gets the contract, neighboring signatures and its own assignment. Pytest runs without a model round trip. On failure a reviewer selects a repair target using actual assertions, then the owner can patch or rewrite it. The suite runs again. Invalid output, repeated failures or the call limit can pause the run. This path is for empty projects using the automatic supervisor. Existing repositories and directly assigned specialists use the interactive tool loop.

For planned WSGI apps with an index.html, an independent worker request checks that the root response matches the file. Failed cases can be rerun for exception locations. Detected assertion failures lock generated test modules against further model edits. If the test itself is incorrect, inspect the contract before starting a revised build. Repeated identical failures can pause a run even before the call budget is spent.

Expand **Prompt usage by call** for character counts and provider-reported input tokens where available. Reports from an older checkpoint may lack per-call measurements.

### Customize specialists and inspect their work

Open **Ask AI → Plan or Build → Agent instructions & artifacts**. Select a role and edit its Markdown before the run. **Browser snapshot** keeps those project settings in this browser. The source defaults live in [ui/agents](ui/agents). The browser bundles the defaults at build time. Role permissions remain in [team.mjs](ui/team.mjs) and cannot be elevated by editing a manual.

Each call uses the selected mission and a review or handoff section, with up to two relevant prior evidence records. Studio also selects up to two [engineering guides](ui/guides) by explicit topic matches for retrieval, events, storage, scaling, identity and integrations. The usage report lists selected guide names and retrieved IDs. Run artifacts include a file contract, named acceptance evidence, per-role assignments, diffs, a review timeline, available tool output and deployment status. The record history is bounded to 150 items and the recent event log to 50. **Export Markdown ZIP** creates a separate local package. It can contain source code and diagnostics. Inspect it before sharing.

Studio checks planned Python files for syntax errors and common incomplete implementations before testing. These checks cannot establish semantic correctness. If a repair regresses the suite, you can restore a higher-scoring draft and rerun verification. Passing case counts alone do not establish product quality.

### Launch a local preview from Studio

For trusted projects only, enable the optional launcher in a separate terminal on the Docker host once per session. The Studio container never receives a Docker socket. Use the port of your Studio instance and the image built for its Python worker.

```sh
python tools/preview.py --studio-port 8787 --image akki-studio-python-studio
```

Open Studio using `http://127.0.0.1:8787` (the origin must match). Enable **Deploy locally after checks** before building, or choose **Deploy locally** on a verified release. This grants permission to run generated code without inspecting every diff. The launcher accepts eligible text files on loopback port 8801 from the configured browser origin. Local processes can also call this service. Turn it off when unused.

A WSGI browser app needs an importable callable, a health endpoint and HTML at the root. Studio checks both endpoints before showing **Open local preview**. A failed launch check can trigger up to two repair attempts. This does not test browser interactions. Each launch uses a separate Docker container and volume on a free loopback port from 8810 through 8819. Stop a preview with `docker stop CONTAINER_NAME` using the name shown by Studio. The volume remains. Closing Studio does not stop previews. These are local development deployments only.

### Follow a build

1. Describe a real outcome. Include the failure cases users care about. Open **Team & permissions** to select a specialist or let the supervisor choose.
2. Watch the tool log. Expand **Specialist memory** to inspect assignments and reports. Each LangGraph specialist has its own goal, notes and permitted tools. The supervisor delegates one assignment at a time, with up to nine calls per assignment. Several roles can work on the same draft over successive turns.
3. Expand **pytest** to check the actual results. Compare the diffs with your acceptance criteria. A green API suite can still miss a broken home page. **Continue** lets you request a regression test or a fix.
4. Save a checkpoint before applying the files. Use **Test repository** to rerun the applied project.

| Specialist | Work it can do |
| --- | --- |
| Architect, research, math | Define contracts, retrieve allowlisted documentation when enabled, check calculations |
| Developer, database, backend | Integrate code, evaluate SQLite statements, implement and test services |
| Frontend | Edit the interface and inspect scripts and API references statically |
| Tester, reviewer | Write regression tests, run checks and report defects |
| Operations, deployment | Assess capacity and propose a local WSGI release |

The context count measures selected graph characters. It excludes instructions, memory, tool results and subsequent model calls. It does not measure billed token savings. Notes are scoped to the specialist inside Studio. Anyone with access to the saved project may read them.

<details>
<summary><strong>Run a reviewed WSGI release locally</strong></summary>

Ask the deployment specialist for a release proposal with a health endpoint. After tests pass, open **Local release** and export the staging bundle. Review every included file for secrets and unsafe code. From the Studio checkout with the worker image built, run:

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

**Start with a specific question.** Select a Python function, open **Ask AI** and expand **Context & sources**. Inspect the preview and adjust the budget before sending. File mode shares the beginning of the file. Function mode uses the call graph.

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

<details>
<summary><strong>What does the model receive, and how does the graph affect token use?</strong></summary>

For Python questions, Studio starts at the selected function, follows callers and callees up to three hops, ranks names against the question and retains connecting paths. It visits at most 160 functions and sends up to 12 node records per packet.

The default Ask graph budget is **8,000 serialized characters**. Instructions, the question and optional captured values are additional. The model can request another listed function within a four-call limit, so later requests can include source outside the first preview. Edits send the complete selected function under a separate limit.

When the provider reports prompt usage, Studio displays input tokens per call. Compare the sum across calls for the same task. Savings depend on the tokenizer, question and follow-ups. A small packet can omit relevant code.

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
