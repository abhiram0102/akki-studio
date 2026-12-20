"""Export AKKI regression inputs without touching checkout files or exporting Git history."""
import argparse
import ast
import json
import subprocess
from pathlib import Path

SOURCE = "backend/services/brain_discovery.py"
TEST = "backend/tests/test_brain_discovery.py"
HISTORY = [
    ("2c31fc7", "test_a_frequent", "discover_sentence_terminators"),
    ("2c31fc7", "test_code_and", "_is_prose"),
    ("4960424", "test_an_abbreviation", "discover_sentence_terminators"),
    ("4960424", "test_a_standalone", "discover_sentence_terminators"),
    ("4960424", "test_the_split_uses", "split_sentences"),
]
CURRENT = {
    "exclude_current_page_with_fragment": ("discover_references", """assert bd.discover_references(['<a href="/wiki/A">'], 'https://example.org/wiki/A#intro') == []"""),
    "keep_single_quoted_query_intact": ("_address_runs", """assert bd.discover_references(["<a href='/search?q=blue&n=1'>"], 'https://example.org/') == ['https://example.org/search?q=blue&n=1']"""),
    "prefer_same_host_ignoring_case": ("discover_references", """assert bd.discover_references(['<a href="https://EXAMPLE.org/a">','<a href="https://other.org/b">'], 'https://example.org/') == ['https://EXAMPLE.org/a']"""),
    "preserve_parenthesized_article_path": ("_address_runs", """assert bd.discover_references(['<a href="/wiki/Mercury_(planet)">'], 'https://example.org/') == ['https://example.org/wiki/Mercury_(planet)']"""),
    "ignore_scheme_relative_url_with_invalid_port": ("discover_references", """assert bd.discover_references(['<a href="//example.org:bad/wiki/A">'], 'https://example.org/') == []"""),
}


def cases(repo):
    def git(*args):
        return subprocess.check_output(["git","-C",repo,*args]).decode("utf8")

    def job(label, origin, symbol, source, tests):
        return dict(label=label,origin=origin,files={SOURCE:source,TEST:tests},
                    focus=SOURCE+":"+symbol,links=[[SOURCE,TEST]],
                    task_prompt="Resolve "+label.replace("_"," ")+". Preserve existing discovery behavior. Generalize to unseen inputs. Never modify tests.")
    for commit, prefix, symbol in HISTORY:
        text=git("show",commit+":"+TEST)
        funcs=[n for n in ast.parse(text).body if isinstance(n,ast.FunctionDef)]
        target=next(n for n in funcs if n.name.startswith(prefix))
        # Retain the original shared test data and earlier regression checks.
        old=git("show",commit+"^:"+TEST)
        tests=old+"\n\n"+ast.get_source_segment(text,target)+"\n"
        yield job(target.name,git("rev-parse",commit+"^").strip(),symbol,git("show",commit+"^:"+SOURCE),tests)
    source=(repo/SOURCE).read_text("utf8")
    tests=(repo/TEST).read_text("utf8")
    for label,(symbol,assertion) in CURRENT.items():
        yield job(label,"checkout "+git("rev-parse","HEAD").strip(),symbol,source,
                  tests+"\n\ndef test_"+label+"():\n    "+assertion+"\n")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("repo",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    args.output.write_text(json.dumps(list(cases(args.repo))),encoding="utf8")
