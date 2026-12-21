"""Run a real Ask request against a local Studio server. Reads one Python package."""
import argparse
import ast
import json
from pathlib import Path
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", type=int)
    parser.add_argument("package", type=Path)
    parser.add_argument("focus")
    parser.add_argument("question")
    args = parser.parse_args()
    files = {p.name:p.read_text(encoding="utf8") for p in sorted(args.package.glob("*.py"))
             if not p.is_symlink()}
    links = []
    for path, body in files.items():
        for node in ast.walk(ast.parse(body)):
            if isinstance(node, ast.ImportFrom) and node.module:
                other = node.module.split(".")[-1]+".py"
                if other in files:
                    links.append([path, other])
    job = dict(repo_id=args.package.name, mode="Ask", focus=args.focus, files=files, links=links,
               task_prompt=args.question+" Cite exact source file and function. Answer in one sentence using only this repository.")
    origin = f"http://127.0.0.1:{args.port}"
    request = Request(origin+"/api/protected/team/stream", json.dumps(job).encode(),
                      headers={"X-Studio-Client":"1","Content-Type":"application/json"})
    result = {}
    with urlopen(request, timeout=230) as stream:
        for line in stream:
            if not line.startswith(b"data: "):
                continue
            result = json.loads(line[6:])
            if result.get("agent") == "localizer" and "artifact" in result:
                print("Retrieved", result["artifact"].get("paths"))
    if not result.get("answer"):
        raise SystemExit(result.get("message") or result.get("pending") or "No answer")
    print(result["answer"])
    for call in result["usage"]:
        print(call["model"], call["agent"], call["tokens"], call["completion_tokens"])
    if result.get("sources"):
        print(origin+"/?evidence="+result["run_id"])
    if result.get("status") != "answered":
        raise SystemExit(result["status"])


if __name__ == "__main__":
    main()
