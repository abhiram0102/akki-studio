# AKKI Studio architecture

Start in **Explore Studio’s source** to inspect the [bundled API modules](../ui/studioSources.mjs). Open the full checkout to follow the React clients and worker as well. These diagrams describe possible paths. The execution and request views show evidence from individual runs.

## 1. Workspace and source analysis

```mermaid
flowchart LR
  D([Developer]) --> W[Welcome.jsx]
  W -->|Open project| R[Repository.jsx]
  R -->|Save or reopen| S[Session.jsx · useShelf]
  S --> DB[storage.mjs · IndexedDB]
  R -->|Background indexing| I[indexWorker.mjs]
  I --> P[repository.mjs]
  R --> M[DependencyMap.jsx]
  R --> F[SourceFlow.jsx]
  M --> C[connections.mjs]
  F --> SF[sourceFlow.mjs] --> C
  C -->|Resolve imports| P
  R --> T[TraceView.jsx]
  T --> G[trace.mjs · callIndex]
  R --> A[RepoAssistant.jsx]
  A --> G
  A --> AI[Assistant.jsx]
  T --> AI
```

[Repository.jsx](../ui/Repository.jsx) owns the active draft and assistant session. [Session.jsx](../ui/Session.jsx) provides the saved graph shelf and request inspector. Browser snapshots, writes through [localFolder.mjs](../ui/localFolder.mjs), and server-side LangGraph checkpoints have separate lifetimes. Applying a patch updates the draft. **Save to folder** writes to the selected directory.

## 2. FastAPI and agent review

```mermaid
flowchart TD
  A[Assistant.jsx] -->|Model limits| Client[api.mjs]
  A --> P[AgentPanel.jsx]
  P -->|Ask, Plan, Build| H[harnessStream.mjs]
  P --> R[RepairPanel.jsx]
  R -->|Repair| H
  Client --> API[main.py · FastAPI]
  H -->|POST and streamed events| API
  API --> Team[routers/team.py]
  API --> Repair[routers/assistant.py]
  API --> Bench[routers/benchmark.py]
  API -->|Limits and direct provider route| Provider[routers/provider.py]
  Team --> Sup[harness/supervisor.py]
  Repair --> Graph[harness/graph.py and nodes.py]
  Bench --> Inv[harness/investigation.py]
  Sup --> Inv
  Sup --> Agents[harness/agents.py]
  Inv --> Agents
  Agents --> Provider
  Graph --> Provider
  Provider --> Model([Configured model])
  Team --> DB[(SQLite checkpoints)]
  Repair --> DB
```

[main.py](../api/main.py) registers routes and the local client check. [harnessStream.mjs](../ui/harnessStream.mjs) sends the selected project and receives server-sent events. The browser modules `harness.mjs` and `graphContext.mjs` are outside this active orchestration path.

| Mode | Runtime | Decision point |
| --- | --- | --- |
| Ask | [Team supervisor](../api/harness/supervisor.py) → intake → evidence and localization → analyst | Clarify ambiguity before answering. No test execution. |
| Plan | Same supervisor → planner | Inspect owners, dependencies, checks and risks. Build reviews the submitted plan again. |
| Build | Supervisor → file owners → verifier → critic | Approve the plan, inspect verified changes and approve the patch before applying it. |
| Repair | [Separate repair graph](../api/harness/graph.py) → [nodes](../api/harness/nodes.py) | Choose explanation, sandbox evaluation or approval-based repair. |
| Benchmark | [Comparison endpoint](../api/routers/benchmark.py) | Compare single and specialist patches on shared failing baselines. Only passing team patches receive critic review. |

### What happens when an agent needs a decision?

```mermaid
flowchart TD
  Intake[Elaborate the request] -->|Missing decision| Pause[LangGraph interrupt]
  Pause -->|Developer reply and checkpoint ID| Intake
  Intake -->|Clear brief| Fork{Parallel dispatch}
  Fork --> Evidence[Evidence]
  Fork --> Localize[Graph localization]
  Evidence --> Join[Combine findings]
  Localize --> Join
  Join -->|Ask| Analyst[Answer]
  Join -->|Plan or Build| Planner[Validate file dependencies]
  Planner -->|Plan| View[Show plan]
  Planner -->|Build| Review{Developer review}
  Review -->|Revise| Intake
  Review -->|Approve| Owners[Stage files in dependency order]
  Owners --> Verify[Run tests in worker]
  Verify -->|Pass| Critic[Review changes]
  Verify -->|Fail| Retry{Repair budget available?}
  Critic -->|Revise| Retry
  Retry -->|Yes| Fix[Edit implementations]
  Fix --> Verify
  Retry -->|No or repeated failure| Stop[Escalate]
  Critic -->|Block| Stop
  Critic -->|Approve| Gate[Developer patch approval]
  Gate -->|Approve and apply| Draft[Browser draft]
```

The [team route](../api/routers/team.py) verifies the job fingerprint and checkpoint before resuming. The planner and file owners can also raise questions and return to intake. [Specialists](../api/harness/agents.py) receive assignment-local state and scoped operations. Shared results persist in the supervisor checkpoint. This is logical separation inside one API process. Generated code runs separately in the worker.

## 3. Execution, tracing and request profiling

```mermaid
sequenceDiagram
  actor Dev as Developer
  participant UI as TraceView.jsx and trace.mjs
  participant API as FastAPI and python_studio.py
  box Internal Docker network · read-only worker container
    participant Runner as runner.py
    participant Child as Restricted trace_job.py process
  end
  Dev->>UI: Select functions and inputs
  UI->>API: POST /api/protected/python-studio
  API->>Runner: POST /run
  Runner->>Child: Launch in temporary directory
  Child-->>Runner: Call, return and error events
  Runner-->>API: Stream events
  API-->>UI: NDJSON
  UI-->>Dev: Overlay observed events on static call graph
```

[Compose](../compose.yaml) places the worker on an internal network with a read-only root filesystem, temporary storage and resource limits. [runner.py](../worker/runner.py) starts a restricted subprocess for each job. For Python tracing, it executes [trace_job.py](../worker/trace_job.py) in that child. The worker container is reused. Agent verification calls the worker through [harness/tools.py](../api/harness/tools.py).

### How an HTTP request reaches Repair

1. Enable **Requests** and reproduce a same-origin API action. [requests.js](../ui/requests.js) adds an identifier and observes the response.
2. [request_trace.py](../api/request_trace.py) profiles the instrumented application. The browser correlates response metadata with the request and retrieves available frames through `/api/studio-runtime-report`.
3. A browser broadcast channel delivers the record to the request inspector. **Inspect in Repair** selects it for [RepairPanel.jsx](../ui/RepairPanel.jsx).
4. Repair sends selected metadata and frames in the job. [nodes.py](../api/harness/nodes.py) uses observed paths to localize code. [slices.py](../api/harness/slices.py) can narrow Python repair context to a definition, failing tests and related code.

Captured requests do not automatically populate every Ask, Plan or Build prompt. A matching source URL is a candidate link. A correlated request records what the instrumented server actually handled.

### What limits a run?

The Compose worker has no host project mount. The API sends file contents over the internal network. The worker constructs a temporary directory per job, starts a child as UID and GID 65534, and removes the directory at job exit. The parent enforces a 24-second wall timeout and attempts to kill the process group on completion.

| Scope | Configured controls |
| --- | --- |
| [Worker container](../compose.yaml) | Read-only root, 64 MiB temporary filesystem, 768 MiB memory, two CPUs, 64 PID limit, internal network, no new privileges |
| [Job child](../worker/runner.py) | 15 CPU seconds, 512,000-byte file size limit, 96 file descriptors, no core dumps, seccomp restrictions including socket creation and connection |
| [Integration checks](../api/test_boundaries.py) | Run an ordinary script through the worker and inspect its UID, working directory, resource limits, seccomp and no-new-privileges flags |

These limits assume the provided Compose configuration. The parent worker serves requests on its internal network. The child runs in a reused container and shares the host kernel. Use trusted projects locally. The integration checks do not establish resistance to hostile code or verify individual syscall filters.

## 4. Shared project memory

[Repository.jsx](../ui/Repository.jsx) assigns an opaque workspace ID. The [directory registry](../ui/projectIdentity.mjs) compares browser directory handles, and browser snapshots keep the ID locally. Imported project files cannot choose a workspace ID.

```mermaid
flowchart LR
  UI[ProjectMemory.jsx] -->|Review, decide, clear| API[routers/memory.py]
  API --> G[(harness.db.knowledge)]
  Team[routers/team.py] -->|AsyncSqliteSaver| CP[(harness.db)]
  Repair[routers/assistant.py] -->|AsyncSqliteSaver| CP
  Execution[python_studio.py] -->|Trace and test summaries| G
  Team -->|Plans and reviewed changes| G
  Repair -->|Failures and approved repairs| G
  G -->|Two-hop retrieval| Context[Role-specific context]
  Context --> Team
  Context --> Repair
```

[knowledge.py](../api/harness/knowledge.py) stores file-to-file edges, records from individual runs and the file versions each record depends on. It normalizes execution-root paths, follows incoming and outgoing dependencies, and skips records whose required versions are missing or changed. Project-wide decisions have no file dependency. Private agent state and the supervisor checkpoint remain separate. The graph stores evidence summaries rather than raw trace arguments or complete file bodies.

### What survives a reset?

| Store | Key | Purpose | Deletion |
| --- | --- | --- | --- |
| LangGraph checkpoints in `/data/harness.db` | Thread UUID and checkpoint ID | Resume a suspended run, replay Repair steps, enforce decisions | Discard the run |
| Graph in `/data/harness.db.knowledge` | Workspace ID and file content hashes | Retrieve evidence from earlier sessions | Clear project memory |
| Browser snapshots in IndexedDB | Snapshot ID | Reopen files, layout and session | Delete the browser snapshot |

The two SQLite files share a Docker volume. They have independent transactions. A checkpoint can commit before the corresponding memory write, so the graph is not a transactional replay log. [The concurrency test](../api/test_boundaries.py) checks overlapping writes and independent deletion. It does not establish multi-process support.

## 5. Where the public benchmark enters

The [public comparison](../benchmarks/README.md) runs the production [Repair graph](../api/harness/graph.py) in evaluation mode. Normal Repair allows a bounded retry after verification failure and pauses for approval before returning edits. Evaluation stops after one proposed patch and never applies it to a workspace. The benchmark excludes interactive Build and persistent project memory.

```mermaid
flowchart LR
  A[Reproduce failure] --> B[Rank and pack source]
  B --> C[Plan repair]
  C --> D[Propose exact edits]
  D --> E[Verify in worker]
  E -->|Failure| F{Retries left?}
  F -->|Yes| G[Diagnose failure]
  G --> D
  G -->|New files| B
  F -->|No| H[Escalate]
  E -->|Green in Repair| I{Human approval}
  I -->|Approve| J[Release draft edits]
  I -->|Reject| H
  E -->|Green in evaluation| K[Score held-out tests]
```
