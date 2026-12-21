# Local workspace engine

Open a folder on the Studio home screen. The left pane searches paths and indexed symbols. Choose a file to open its source. **Imported by** follows callers at their import line, **Imports** opens dependencies, and **Symbols** jumps to definitions in the current file. The graph shows static import candidates. Dynamic calls, re-exports, aliases, multiline statements and ambiguous modules can be incomplete. Use Full Studio for detailed parsing, editing tools, Ask AI, execution and traces.

## Two ways to open a checkout

- **Linked folder** uses the browser's directory handle. Choose Open folder or drop a folder onto the home screen. The browser can ask for permission again on reopen. Save or Ctrl/Cmd+S requests write permission for the current file. A comparison with the original text blocks an overwrite after an external change. Download the draft or reload from disk to resolve a conflict. Switching to Full Studio loads the existing complete snapshot and applies its 512 MiB limit.
- **Registered local folder** uses the same Studio UI and FastAPI application. Only register trusted folders on a private machine. Registration defaults to read-only and Git acceleration is opt-in. The API accepts opaque workspace IDs and paths present in its manifest. The browser cannot choose arbitrary server directories.

For a local source installation, run the following from the checkout with Node 22, Python 3.12, Git and an active virtual environment. Replace the path with a trusted checkout. On Windows PowerShell use forward slashes in the JSON path and assign the environment variables with $env:NAME = 'value'.

```sh
npm ci
npm run build
python -m pip install fastapi==0.115.12 uvicorn==0.34.2 httpx==0.28.1 'pydantic>=2.11,<3' 'langgraph>=1.0,<2' 'langgraph-checkpoint-sqlite>=3,<4'
export STUDIO_PUBLIC="$PWD/dist"
export STUDIO_FOLDERS='[{"path":"/absolute/path/to/project","write":true,"git":true}]'
export HARNESS_DB="$HOME/.studio-harness.db"
python -m uvicorn main:app --app-dir api --host 127.0.0.1 --port 8820
```

Visit http://127.0.0.1:8820 and choose **Open folder**. Keep this service on loopback. Other local programs can call the API. Common secret filenames and links are excluded, but registration grants read access to the folder. Keep sensitive directories out. The optional execution worker and model still require their usual configuration.

**Save** writes an existing Python, JS or TS source in a writable mount after checking the original bytes for conflicts. **Full Studio** opens a separate browser snapshot of supported source and configuration files. Large mounts offer a folder prefix to keep analysis bounded. A scoped snapshot loses relationships outside its scope. Use the linked workspace for direct edits and watching.

**Folder copy** remains a snapshot fallback. Browser directory enumeration can be slow before Studio receives the files. It cannot watch changes on disk.

## Persistence and updates

A worker enumerates paths, publishes a searchable file list and reads eligible source in bounded batches. The editor opens the selected file independently. Non-code assets stay on disk until selected. Preview is capped at 8 MiB. The fast graph scans Python, JavaScript and TypeScript variants up to 1,500,000 bytes per file. Oversized and unreadable files are counted separately.

IndexedDB stores 64 graph partitions per project with file stamps, content hashes, declarations, line numbers, import specifiers and resolved targets. It does not store complete source bodies in the fast graph. Workspace identifiers derive from browser handle identity or the registered folder's resolved project directory. Browser site data controls remove the cache and recent directory handles. **Rebuild** re-reads source, bypassing the cached graph. Storage failures switch to memory-only operation.

Browser directory observation is used where supported. Windows mounts use directory change notifications checked by the worker. Other configurations poll metadata. New and deleted paths trigger import re-resolution. Changed files are hashed and only changed content is parsed again. Unchanged length and timestamps can hide changes on filesystems with coarse timestamps. Rebuild if checkout tools preserve metadata. Background tabs can delay polling. The graph represents saved source.

## Reading the Full Studio map

**Architecture** groups files by directory. Expand folders to reveal internal references. At higher densities Studio lists directed pairs and counts each relation separately. Toggle **Diagram** for the draggable layout. Larger views page through ranked nodes with their strongest counterpart. **Around file** follows incoming and outgoing edges across the whole snapshot. Select an arrow or count to search references and jump to either source location. The file's first line is used when only the module is known.

Imports and re-exports identify module references. Calls use import bindings and matching definitions. Render links denote JSX use. The HTTP filter compares literal methods and paths with unique declarations. Matching paths on different hosts, missing router prefixes, scope shadowing and dynamic dispatch can mislead static analysis. Use execution traces to confirm what ran. **Unlinked** lists files without cross-file evidence in this snapshot, including unsupported formats, external dependencies and parse warnings. It does not mean the file is unused.

## Browser measurements

One Windows machine, built-in browser, **Open folder** with a writable Git-enabled mount containing [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) at 90477c55 and [TypeScript](https://github.com/microsoft/TypeScript) at fa381208a. Clone the two checkouts as siblings under one registered directory. Keep the same origin for cache reuse. The header reports time from selection to editor and graph readiness. **Rebuild** bypasses browser graph records.

| Run | Editor | Fast graph |
| --- | ---: | ---: |
| First open | 6.58 s | 26.04 s |
| Rebuild | Already open | 23.79 s |
| Second rebuild | Already open | 19.69 s |
| Reopen with one file changed | 5.44 s | 8.27 s |
| Reopen with unchanged files | 0.85 s | 2.91 s |

131,890 files listed, 60,490 sources parsed, 31 oversized, 20 unreadable or protected. **Inspect index exclusions** lists the paths. Files include invalid UTF-8 and UTF-16 compiler fixtures. Saving an edit in DefinitelyTyped/scripts/clean-node-modules.js and editing externally each resulted in one reparse and 60,489 reused records. The external edit appeared in the open editor.

A previous disk-only TypeScript rebuild took 117.28 s. Bulk Git reads avoid opening thousands of files individually. The API compares checkout size and timestamps with stage-zero index entries and falls back to disk when they differ. This is a metadata optimization. Disable Git acceleration for repositories with custom checkout filters or preserved timestamps. The editor always reads disk. These measurements cover the fast index, not a full AST of every file, native browser directory enumeration, or a guaranteed latency across hardware. On AKKI, Full Studio separately imported 794 sources from 1,067 listed files in 11.8 s and 6.7 s on separate opens.

Run `npm test` and, from the api directory, `python -m unittest test_workspace`.

## Trace a local application

1. Build Studio. Serve `dist/requests.js` and `dist/recorder.html` from the application's own origin at `/studio/requests.js` and `/studio/recorder.html`. Include `<script src="/studio/requests.js"></script>` before the frontend bundle. The recorder is a development tool for trusted local machines. Do not ship it in a public deployment.
2. For FastAPI, install `api/request_trace.py` in the application and call `install_request_trace(app, root=...)` with the Python source directory before startup. Proxy `/api/` on the same loopback origin, preserving the Host and trace headers. Trace data includes function names, argument types, timings, route templates, response bytes and chunk counts. No request or response bodies are required.
3. Open that checkout in Full Studio. **Map → HTTP paths** follows a shortest static entry path through HTML, imports and JSX. Select a source candidate. A matched route, handler calls and a nearby response reader are candidates only. Conditional branches, deployed bundles and the running revision can differ.
4. In **Requests**, enter the local app origin, for example `http://localhost`. Choose **Connect local app**. Verify the destination on the recorder page, click **Start recording**, then open the real app in another tab and perform the action. Stop recording when done. Capture expires after ten minutes. If the browser isolates the opener, select a report in the recorder, copy it and use **Import report**. Only import trusted reports. For a same-origin integration use **Start capture** instead.
5. Select a request. The browser caller is the executing script location. Source candidates come from method and path, without source-map attribution. The handler label distinguishes an endpoint match from an observed entry. Open **All events** for coroutine suspension, resumption, return types and middleware. The timing diagram summarizes the request. Profiling adds overhead and can omit other threads or truncate long calls. The request list is in memory and closes with the panel.

## Investigate missing relationships

Documentation paths, npm script references, build files, navigation and filename suffixes are separate evidence categories. A suffix can match even if an environment variable resolves elsewhere. Relative file operations can depend on the working directory. Literal path matching does not execute scripts.

**Investigate** finds additional filename mentions with unique local targets. **Review with agent** sends at most 24 path pairs, line numbers and matched names to the configured model. Only use it if that provider may see these names. A read-only LangGraph reviewer ranks up to eight suggestions per group. An invalid answer gets one retry. Unknown IDs are rejected. No suggestion changes the graph. Inspect both sources before relying on it.

The AKKI browser check covered 797 source and configuration files, including three newly included Dockerfiles. The number without cross-file evidence fell from 348 to 236. Of the remainder, 197 had no supported reference in that format, 30 had external or unresolved imports and 9 had no resolved cross-file reference. Two live GET requests returned HTTP 200 with completed Python event reports. The 47 static matches include multiple possible frontend files for some routes. These are observations on one private checkout, not a universal accuracy score.
