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
    ("2c31fc7", "test_code_and", "split_sentences"),
    ("4960424", "test_an_abbreviation", "discover_sentence_terminators"),
    ("4960424", "test_a_standalone", "discover_sentence_terminators"),
    ("4960424", "test_the_split_uses", "split_sentences"),
]
# Behavioral contracts against unmodified checkout files. No injected mutations.
CONTRACTS = [
    ("identity", "resolve", "canonical_ties_independent_of_pair_orientation",
     "assert m.resolve([(0.97,'red','tan')]) == m.resolve([(0.97,'tan','red')])",
     "assert m.resolve([(0.94,'blueberry','berry'),(0.91,'berry','fruit')])['blueberry'] in ('berry','fruit')"),
    ("meaning", "_label", "exclude_punctuation_only_tokens",
     "assert m._label(['alpha .... ;;;;'], []) == ['alpha']",
     "assert m._label(['ocean river'], ['river']) == ['ocean']"),
    ("meaning", "_label", "enforce_minimum_four_letters_after_stripping",
     "assert m._label(['cat. dog, river'], []) == ['river']",
     "assert m._label(['Lake; lake', 'LAKE'], []) == ['lake']"),
    ("stats_math", "log_likelihood_ratio", "zero_overlap_has_positive_g_squared_for_disjoint_margins",
     "assert abs(m.log_likelihood_ratio(0, 50, 50, 100) - 138.6294) < 0.0001",
     "assert m.log_likelihood_ratio(10, 20, 50, 100) == 0"),
    ("stats_math", "log_likelihood_ratio", "score_zero_for_joint_count_exceeding_a_marginal",
     "assert m.log_likelihood_ratio(12, 10, 20, 100) == 0",
     "assert m.log_likelihood_ratio(30, 30, 30, 100) > 0"),
]


def cases(repo):
    def git(*args):
        return subprocess.check_output(["git","-C",repo,*args]).decode("utf8")

    def job(label, origin, symbol, source, tests):
        if symbol not in {node.name for node in ast.parse(source).body if isinstance(node,ast.FunctionDef)}:
            raise ValueError(f"Missing symbol {symbol} in revision {origin}")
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
    for module,symbol,label,assertion,guard in CONTRACTS:
        path=f"backend/services/brain_{module}.py"
        test=f"backend/tests/test_{module}_contract.py"
        tests=(f"from backend.services import brain_{module} as m\n\n"
               f"def test_preserve_behavior():\n    {guard}\n\n"
               f"def test_{label}():\n    {assertion}\n")
        yield dict(label=label,origin="checkout "+git("rev-parse","HEAD").strip(),
                   files={path:(repo/path).read_text("utf8"),test:tests},focus=path+":"+symbol,
                   links=[[path,test]],task_prompt="Resolve "+label.replace("_"," ")+
                   ". Preserve other behavior. Generalize to unseen inputs. Never modify tests.")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("repo",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    args.output.write_text(json.dumps(list(cases(args.repo))),encoding="utf8")
