"""Prepare public Git regression pairs from local clones. Never modify a checkout."""
import argparse
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile


CASES = [
    {
        "project": "packaging",
        "rev": "8efde605cc2666f4ab75e028b578b395ba288401",
        "src": "packaging",
        "target": "packaging/dependency_groups.py",
        "tests": [
            "tests/test_dependency_groups.py"
        ],
        "issue": "Self-inclusion through an alternate spelling of a dependency group name should report a cycle consistently with normalized names."
    },
    {
        "project": "humanize",
        "rev": "ca892b368a535a79cc5e2181d052245b94fd6652",
        "src": "humanize",
        "target": "humanize/number.py",
        "tests": [
            "tests/test_number.py"
        ],
        "issue": "When rounding a large number for word display reaches the next magnitude, carry the rounded result into that unit. Preserve custom formatting and signs."
    }
]


def prepare(spec, repo, wheel):
    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args]).decode("utf8")

    rev = spec["rev"]
    entries = git("ls-tree", "-r", "--name-only", rev+"^", "src/"+spec["src"])
    files = {p[4:]:git("show", rev+"^:"+p) for p in entries.splitlines() if p.endswith(".py")}
    if spec["src"] == "humanize":
        with ZipFile(wheel) as dist:
            files["humanize/_version.py"] = dist.read("humanize/_version.py").decode()
    files.update({p:git("show", rev+":"+p) for p in spec["tests"]})
    return dict(files=files, project=spec["project"], issue=spec["issue"],
                focus=spec["tests"][0], target=spec["target"],
                reference=git("show", rev+":src/"+spec["target"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for key in ("packaging", "humanize", "wheel", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for case in CASES:
        data = prepare(case, getattr(args, case["src"]), args.wheel)
        with (args.out / (case["project"]+".json")).open("x", encoding="utf8") as f:
            json.dump(data, f)
