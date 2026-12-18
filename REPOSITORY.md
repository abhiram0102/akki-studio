# Studio repository view

Choose **Open folder** or **Open ZIP or files** to replace the current browser snapshot. A local Git checkout works like any other folder. Choose **Upload** to add files at the root. Use **+ File** for a new nested path. Import is read-only. In a linked folder, choose **Save to folder** to write changed and new files plus graph metadata in `.akki/studio-graph.json`. Studio compares disk contents before writing and flags conflicts. Multi-file saves are not atomic. Check the reported path on failure. Removing a file from the draft leaves its original on disk. Graph metadata is limited to 8 MiB. Reopen the same folder to restore it.

**Export ZIP** keeps the edited file contents and paths, including binaries. Manual artifact associations are stored in `.akki/artifact-links.json` when present. Export before closing or switching projects. Repository mode uses a browser snapshot and one undo level. Browser snapshot stores a timestamped snapshot in this browser. Repository export does not preserve permissions, symlinks, empty directories or Git hosting metadata.

## Navigation and editing

* **Map** groups folders and draws resolved imports and manually linked artifacts. Expand a folder by clicking it. Click a file to enter **Files**. Use search or collapse folders if the map exceeds 130 nodes.
* **Files** expands a source file into a syntax tree. Click a statement to select its code. Follow the arrow next to a resolved call to open its definition. Edit the highlighted source in the right pane. CodeMirror also supports undo in the active file.
* Python and JavaScript/TypeScript have structural views. Other UTF-8 files open as text. Files larger than 1.5 million characters omit syntax analysis. Resolution is static and may miss aliases, dynamically dispatched calls, re-exports and package-specific import paths.
* Select a top-level Python function and use **Rename**. Review the proposed definition, direct imports and calls for shadowing, indirect references and tests. For model-assisted edits, see [Ask AI](README.md#ask-ai).
* Select a function, open **Artifacts**, select a file, and link it to the function. Links document associations. Python still reads files by path. The binary viewer shows byte counts and hex, plus previews for common image formats.

## Running code

Run only trusted projects. Import and navigation happen in your browser. Running or testing sends all files under the execution root to the local isolated worker, including hidden files if present. Choose a clean working folder without credentials, dependency caches or private files. Pick the directory containing your importable packages as the execution root.

* **Run function** accepts a JSON object as a single argument, or an array of positional arguments. Select an importable module function. Instance methods need an instance and nested functions need their enclosing scope. Use a wrapper for these.
* **+ Path** appends a function to a sequence. **Run path** gives each subsequent function the previous return value. Click a queued step to remove it. This is linear execution, without automatic branch routing, merging, or checkpoint restoration.
* **Run file** runs Python with the JSON input on stdin. **Run selection** runs the selected statements in a fresh script with the input bound to `state`. Include any required imports or definitions. An isolated return or break statement may need its surrounding function or loop.
* **Test repository** runs pytest from the execution root. Execution uses the existing worker environment, with no network or automatic dependency installation.

Local folders support up to 100,000 included files and 512 MiB. ZIP and loose file import supports up to 30,000 files and 128 MiB uncompressed. Runs accept up to 10,000 files and 42 MB including base64 data, with a 48 MB serialized request cap and 24-second timeout. A smaller execution root can be used for larger projects.

## Execution graph

Select a Python function in Files and click **Trace calls**, or open **Execution graph** and search by name or file. **Choose entry** focuses a call tree. **+ Add function** includes another entry point. Click nodes to toggle selection before running.

**Code calls** uses the functions and imports found in the source to draw possible connections. Studio invokes each independent selected entry with the JSON input. Selecting a caller and one of its dependencies runs the caller once. Its own Python branches determine when the dependency executes. Unselected dependencies still execute if the code requires them. Static resolution can miss dynamic dispatch. A solid edge represents a recorded call. Use **Neighbors** for incoming and outgoing connections.

**Wire branches** uses only selected steps. Connect ports or use **From function** and **Connect to**. Each root receives the input independently. JSON arrays supply positional arguments at a root. A single incoming wire supplies one return value. A join receives positional arguments in wire creation order. Fan-out passes the same object to each consumer. Choose Parallel for up to four overlapping threads or Sequential for one at a time. Shared objects can be mutated by multiple steps. Cycles are rejected. Save to folder preserves wiring and writes pending source edits.

**Run selected** streams events from the isolated worker. Playback can lag a fast run. Pause, step, scrub, or jump to **End**. **Follow** centers the current node. **Fit** restores the overview. **Values** shows captured arguments, returns, exceptions and local variables. **Source** highlights executed lines. A wired graph shows each step separately and groups internal calls under the step's output. **Log** shows the process output.

Tracing covers Python frames in the project on the traced thread. Native calls, dynamically generated code, separate threads, and some decorators and generators may not be represented. Standalone execution requires an importable function with satisfied dependencies. Snapshot values are bounded, with basic redaction of common secret field names. Do not use sensitive inputs. Traces capture up to 220 calls, 100 line visits per call and roughly 460 KB of events. Timing includes instrumentation overhead.
