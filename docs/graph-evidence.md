# What evidence reaches the model?

Ask AI → Ask → **Source evidence** shows file ranges, the reason for retrieval and a file hash. Open the local evidence report to review the answer and provider usage after the run. The link requires the original server checkpoint. Treat the URL and answers as private.

The localizer looks for declarations across the submitted files, ranking identifiers, explicit paths and graph proximity. It reads Python definitions with the AST and considers direct named calls within the file or its neighbors. Ambiguous targets are skipped. Other languages use lexical matches. A graph window around matching vocabulary is the fallback. A static edge is a candidate, never proof of execution. Ask and Explain number lines. Plan receives unnumbered source. The worker's failing tests and targeted repair slices retain priority during debugging.

All LangGraph model calls share a prompt budget and history filter. The existing memory store checks anchored file versions. The filter removes duplicate summaries and limits historical non-decision evidence to relevant paths and role permissions. Decisions can span files. Build owners receive their assigned file and declared dependencies. Oversized dependency prompts stop instead of silently losing code. Review uses the diff and worker delta. Approval and test gates remain separate from model opinions.

Ask and Explain withhold several unsupported outputs, including out-of-range recognized citations, uncited answers when ranges exist, tool markup and common unsupported execution claims. A range check cannot establish that a statement follows from the cited line. Dynamic dispatch, aliases, paths containing spaces, unusually formatted references and incomplete excerpts can lead to misses. Check the implementation before relying on an answer. A report records the snapshot, not subsequent edits.

## Measured Ask runs

We sent the same source and question to the previous Studio service and the updated service through the team stream API. Both used Qwen4-35B-A3B-Fable-5-Q8_0 for intake and analysis, with no prior conversation or persistent memory. Each cell counts provider input + output tokens for both calls. The score requires a correct answer supported by the actual retrieved implementation. A correct guess without the source receives no credit.

| Python package scope | Previous | Updated | Source-supported answer |
|---|---:|---:|---|
| Private AKKI services, 16 files | 3250 + 274 | 1188 + 181 | No → Yes |
| Click, 17 files | 3239 + 226 | 450 + 163 | No → Yes |
| Requests, 19 files | 3606 + 423 | 920 + 264 | No → Yes |
| ItsDangerous, 8 files | 3499 + 327 | 410 + 284 | Yes → Yes |
| Total | 13,594 + 1,250 | 2,968 + 892 | 1/4 → 4/4 |

The final paired comparison used 78.2% fewer input tokens and 74.0% fewer total tokens. AKKI's baseline returned a tool request. Click's baseline gave the wrong codec. Requests' baseline identified the expected outputs as inference without the function body. The final citations were checked by hand. During development an earlier build cited nearby incorrect lines, prompting explicit line numbering.

These are four named-function questions on package subsets. The first three informed development. ItsDangerous was added after the build was frozen. One additional replay with the published script used 713 tokens on ItsDangerous. Development calls and that replay are outside the paired table. These numbers do not measure whole-repository recall, cross-session memory savings, general bug fixing, Plan or Build performance.

## Replay public cases

Use Python 3.12+ and a running Studio with the model configured. Run against each service port separately. The script reads direct Python files and derives local from-import links without executing the package. Use public source or a package you are authorized to send to the configured provider.

```sh
git clone https://github.com/pallets/click ../ctx-click
git -C ../ctx-click checkout 656c391b60c93f2cb052967f7e9c66a8d678900d
git clone https://github.com/psf/requests ../ctx-requests
git -C ../ctx-requests checkout 76dfda3dbbe33933fa68700320ad889a3b97aa6a
git clone https://github.com/pallets/itsdangerous ../ctx-its
git -C ../ctx-its checkout 672971d66a2ef9f85151e53283113f33d642dabd
python benchmarks/context_probe.py 8804 ../ctx-click/src/click core.py "What codec and error handling does make_str use on UnicodeError?"
python benchmarks/context_probe.py 8804 ../ctx-requests/src/requests models.py "What does guess_json_utf return for a UTF-8 BOM and for zero null bytes without a BOM?"
python benchmarks/context_probe.py 8804 ../ctx-its/src/itsdangerous serializer.py "What are the default encoding and errors arguments for want_bytes and what happens to bytes input?"
```

Check Click utils.py line 53, Requests utils.py lines 1019 and 1024, and ItsDangerous encoding.py lines 12–17. The AKKI source and local run records remain private.
