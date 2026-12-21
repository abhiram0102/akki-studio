# Local workspace engine

Open a folder on the Studio home screen. The left pane searches paths and indexed symbols. Choose a file to open its source. **Imported by** follows callers at their import line, **Imports** opens dependencies, and **Symbols** jumps to definitions in the current file. The graph shows static import candidates. Dynamic calls, re-exports, aliases, multiline statements and ambiguous modules can be incomplete. Use Full Studio for detailed parsing, editing tools, Ask AI, execution and traces.

## Two ways to open a checkout

- **Linked folder** uses the browser's directory handle. Choose Open folder or drop a folder onto the home screen. The browser can ask for permission again on reopen. Save or Ctrl/Cmd+S requests write permission for the current file. A comparison with the original text blocks an overwrite after an external change. Download the draft or reload from disk to resolve a conflict. Switching to Full Studio loads the existing complete snapshot and applies its 512 MiB limit.
- **Local launcher** is a separate read-only explorer for large repositories. This avoids the directory upload picker and runs without Docker or a model. Run the following commands in the Studio checkout with Node 22 and Python 3.10 or newer.

```sh
npm ci
npm run build
python tools/workspace.py /path/to/project --port 8810
```

Open the printed loopback URL. Keep the process running while browsing. Stop it with Ctrl+C. Reuse the same host, port and browser profile for cache reuse. The server binds to 127.0.0.1 and accepts project reads only for its selected folder and same-origin client. Common credential paths, links, dependency caches and generated directories are excluded. Use a trusted local machine. Other local programs can make requests to the server. Do not expose it on a public network or use it for directories containing sensitive data. The launcher does not provide the execution or model API.

**Folder copy** remains a snapshot fallback. Browser directory enumeration can be slow before Studio receives the files. It cannot watch changes on disk.

## Persistence and updates

A worker enumerates paths, publishes a searchable file list and reads eligible source in bounded batches. The editor opens the selected file independently. Non-code assets stay on disk until selected. Preview is capped at 8 MiB. The fast graph scans Python, JavaScript and TypeScript variants up to 1,500,000 bytes per file. Oversized and unreadable files are counted separately.

IndexedDB stores 64 graph partitions per project with file stamps, content hashes, declarations, line numbers, import specifiers and resolved targets. It does not store complete source bodies in the fast graph. Workspace identifiers derive from browser handle identity or the launcher's resolved project directory. Browser site data controls remove the cache and recent directory handles. **Rebuild** re-reads source, bypassing the cached graph. Storage failures switch to memory-only operation.

Browser directory observation is used where supported. Windows launchers use directory change notifications checked by the worker. Other configurations poll metadata. New and deleted paths trigger import re-resolution. Changed files are hashed and only changed content is parsed again. Unchanged length and timestamps can hide changes on filesystems with coarse timestamps. Rebuild if checkout tools preserve metadata. Background tabs can delay polling. The graph represents saved source.

## Browser measurements

Windows, built-in browser, local launcher. Fresh IndexedDB namespace, followed by a reload. The checkout and OS filesystem cache may already be warm. The editor timer stops at CodeMirror creation. The graph timer stops when the worker's completed index reaches the UI, including the local storage transaction. Both begin at workspace initialization, excluding process launch, navigating to the page and user interaction. Graph and editor load concurrently.

| Checkout | Listed files | First editor | First graph | Reopened graph | Parsed | Oversized / unreadable |
|---|---:|---:|---:|---:|---:|---:|
| Private AKKI checkout | 1,067 | 0.35 s | 0.64 s | 0.32 s | 481 | 1 / 0 |
| Django 75c3564 | 7,108 | 1.21 s | 3.08 s | 0.38 s | 3,054 | 0 / 0 |
| FastAPI a667b69 | 3,305 | 0.44 s | 1.18 s | 0.24 s | 1,249 | 0 / 0 |
| TypeScript fa381208a | 70,178 | 1.91 s | 18.09 s | 2.05 s | 27,623 | 3 / 8 |

These are individual observations. A later TypeScript reload took 8.71 s with zero reparses. After tightening edge resolution to code targets, a forced disk rebuild took 117.28 s, above the 30 s target. Its next reload took 4.40 s and reused all 27,623 parsed files. Timing depends on disk and host load. The file count includes assets and languages outside the fast index. These numbers do not establish a 100,000-source-file latency guarantee, a language-server accuracy result or browser directory-picker performance.

To reproduce, clone [Django](https://github.com/django/django), [FastAPI](https://github.com/fastapi/fastapi) or [TypeScript](https://github.com/microsoft/TypeScript), check out the listed revision, build Studio, start the launcher and open its URL in a new browser profile. Record the two header times and footer counts, then reload and check the reuse count. For the watcher check, use a disposable Django checkout at the listed revision. With the page open, replace django/http/request.py with its version from the 5.2 tag, then restore the original. Studio observed 10,141 → 10,142 → 10,141 import candidates. Each change parsed one module and reused 3,053. Switching django/__init__.py between these revisions also updated the open editor automatically.

Run `npm test` and `python -m unittest tools.test_workspace` for regression checks.
