# AKKI Studio

Inspect a local repository, follow calls across files and replay Python execution with inputs, returns and line visits. Explore Python and JavaScript/TypeScript structure in the browser. Use the optional model assistant to examine a function and review proposed edits.

## Run locally

Install Docker with Compose, then run

```sh
git clone https://github.com/abhiram0102/akki-studio.git
cd akki-studio
docker compose up --build
```

Open [localhost:8787](http://localhost:8787). The UI starts with an editable Python file. Choose **Open folder** or **Open ZIP / files** for an existing codebase. Stop with `docker compose down`.

1. Use **HLD** to follow imports or **LLD** to expand functions and statements. Click a symbol to select the corresponding source.
2. Open **Execution graph**, choose an importable function, enter JSON, and press **Run selected**. Use an array for positional arguments or an object for one dictionary argument.
3. **Wire branches** lets you construct a directed acyclic graph. Drag nodes to position them, connect ports and click wires to remove them. Joins receive positional arguments in wire order. Parallel mode uses up to four threads in one Python process. Independent tasks can overlap, but the GIL can limit CPU-bound speedups. Use sequential mode for code with shared mutable state.
4. **Save graph** stores the complete working snapshot, including binaries, inputs and positions in IndexedDB on this browser and origin. Reopen it through **Saved graphs**. Export ZIP for source changes. ZIP export does not include the execution layout or recorded values.

### Model configuration

The assistant is optional. Set `MODEL_URL` to an OpenAI-compatible chat completions endpoint and `MODEL_NAME` to a model ID. For example, with a local Ollama server reachable from Docker and a model already installed, set these variables in an untracked `.env` next to compose.yaml.

```
MODEL_URL=http://host.docker.internal:11434/v1/chat/completions
MODEL_NAME=gemma3:4b
```

If your provider needs authentication, set `MODEL_KEY` in your environment. Recreate the Studio service after changing settings. Requests may include code for the selected function and neighboring symbols. Runtime values are opt-in. Review the diff and run tests before saving changes.

### Frontend and API tracing

**App requests** listens for instrumented same-origin fetch and XMLHttpRequest traffic under /api/ from another tab. For a FastAPI app, install the middleware in api/request_trace.py, serve ui/requests.js before your app bundle, and reverse-proxy Studio and your app under the same origin. The capture switch expires after ten minutes. It records the route template, handler, browser and server timings and response status, excluding request bodies, credentials and query strings. Pass a trusted application source directory as `install_request_trace(app, root=...)` to enable local development profiling for same-origin localhost requests. With no root only HTTP timing is reported. The event list includes calls, coroutine suspension and resumption, return types, bytes and chunks. Click a matched event to open its source. Profiling adds overhead. Each report contains at most 256 events from the event-loop thread. Database internals, thread pools, other processes and external services are outside this scope. Workers use a private temporary directory for single-use reports with a 120-second retrieval window. Keep this instrumentation off production servers.

### Explore a repository

Open a folder or ZIP. Source only skips dependencies and build outputs on folder imports. Files · LLD opens the tree. HLD groups static references and lets you inspect their evidence. Flow follows supported HTTP method and path matches, call arguments and return expressions across Python and JavaScript/TypeScript files. These matches are candidates. Verify executed calls separately in App requests. Ambiguous routes and dynamic dispatch may be unresolved.

### Scope and safety

This is a local development tool for trusted code. Keep the port bound to loopback. No multi-user authentication is provided. The execution container uses resource limits, temporary storage, a restricted user and syscall filtering. Do not run hostile projects or include credentials. Imported files under the execution root are sent to the local API when executing. Model requests go to the provider you configure. Saved projects remain in browser storage until cleared.

The Python worker ships with pytest. Add your project's dependencies to worker/Dockerfile and rebuild as needed. JavaScript and TypeScript support is static. Dynamic dispatch, closures, instance methods and source maps have limited support. See [the repository guide](REPOSITORY.md) for trace limits and execution details.

### Development

Use Node 22 and Python 3.12. Run `npm ci`, `npm test`, `npm run build` and `python worker/test_trace.py`. Contributions with a reproducible example and regression test are welcome.

MIT licensed. See [LICENSE](LICENSE).

## Graph context for Python questions

Select a function in the execution graph and open its assistant. The preview shows the initial graph data before sending. The default graph budget is 1,400 serialized characters. The question, instructions and optional trace excerpt are additional. When the model provider supplies prompt usage, the panel displays its input token count for each call.

Studio walks up to three hops through callers and callees, ranks names against the question and retains connecting paths. It visits at most 160 functions and sends up to 12 node records. The model can request source for another listed node within a four-call limit. Each request rebuilds a bounded packet from the current selection. A request for another node can send code beyond the initial preview. Inspect your repository for secrets before connecting a remote provider.

Edges describe static calls or explicitly drawn wires. Dynamic dispatch can leave gaps. A partial excerpt may omit relevant logic, so check the original function before relying on a conclusion. Proposed edits use the complete selected function and a separate size limit. Token savings depend on the question, tokenizer and number of follow-up requests.
