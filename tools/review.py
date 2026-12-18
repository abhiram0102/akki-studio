"""Commit a reviewed Studio change on a new branch without changing the working tree."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


def git(*args, data=None, env=None):
    return subprocess.run(["git", *args], input=data, stdout=subprocess.PIPE,
                          check=True, env=env).stdout


def review(bundle, subject):
    if not subject.strip():
        raise ValueError("Supply a commit subject")
    head = git("rev-parse", "--verify", "HEAD").decode().strip()
    if git("status", "--porcelain"):
        raise ValueError("Use a clean checkout and keep the change file outside it.")
    tree = {}
    for entry in git("ls-tree", "-r", "-z", head).split(b"\0"):
        if entry:
            meta, path = entry.split(b"\t", 1)
            mode, _, oid = meta.decode().split()
            tree[path.decode()] = (mode, oid)
    changes = bundle["changes"]
    if not isinstance(changes, list) or not changes:
        raise ValueError("Empty change set")
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / "index"))
        git("read-tree", head, env=env)
        seen = set()
        for item in changes:
            path = item["path"]
            parts = path.split("/")
            if (any(c in path for c in "\n\r\0\\:") or path.casefold() in seen or
                    any(p in ("", ".", "..") or p.lower().rstrip(" .") == ".git" for p in parts)):
                raise ValueError("Invalid or duplicate path")
            seen.add(path.casefold())
            mode, oid = tree.get(path, ("100644", None))
            if mode not in ("100644", "100755"):
                raise ValueError("Only regular text files can be changed")
            old = item["before"]
            if oid:
                if old is None or git("cat-file", "blob", oid) != old.encode("utf8"):
                    raise ValueError("Base has changed at " + path)
            elif old is not None or Path(path).exists():
                raise ValueError("Unexpected base at " + path)
            new = git("hash-object", "-w", "--stdin", data=item["after"].encode("utf8")).decode().strip()
            git("update-index", "--add", "--cacheinfo", mode, new, path, env=env)
        result = git("write-tree", env=env).decode().strip()
        if result == git("rev-parse", "HEAD^{tree}").decode().strip():
            raise ValueError("No changes")
        commit = git("commit-tree", result, "-p", head, "-m", subject).decode().strip()
        branch = "studio/review-" + str(time.time_ns())
        git("update-ref", "refs/heads/" + branch, commit, "0" * len(commit))
        return branch


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("-m", "--message", required=True)
    args = parser.parse_args()
    print(review(json.loads(args.bundle.read_text(encoding="utf8")), args.message))
