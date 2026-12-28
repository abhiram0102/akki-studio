import ast
"""Local supervisor. Source lives in the request closure, never in the job checkpoint."""
import difflib
import json
import re
import time
from graphlib import TopologicalSorter
from pathlib import PurePosixPath
from typing import Literal, TypedDict

from langgraph.graph import START, END, StateGraph
from langgraph.types import interrupt
from pydantic import BaseModel, Field

from .agents import (agent, intake_agent, verifier_agent, critic_agent, patch_agent,
                     parse, PROMPT_LIMIT)
from .investigation import investigate
from .evidence import check_answer, cited_retry
from .state import Job
from .tools import test_file


class TeamJob(Job):
    mode: Literal["Ask","Plan","Build"]
    task_prompt: str = Field(min_length=1,max_length=160000)
    stack: Literal["python","javascript","typescript"]="python"
    profiles: dict[str,str] = Field(default_factory=dict,max_length=20)
    history: str = Field(default="",max_length=3000)


class Assignment(BaseModel):
    path: str = Field(min_length=1,max_length=400)
    owner: Literal["backend","frontend","data","tests","operations"]
    purpose: str = Field(min_length=1,max_length=800)
    needs: list[str] = Field(default_factory=list,max_length=24)


class Design(BaseModel):
    approach: str
    files: list[Assignment] = Field(min_length=1,max_length=18)
    checks: list[str] = Field(min_length=1)
    risks: list[str]


class State(TypedDict,total=False):
    identity: str
    request: str
    answers: list[str]
    brief: dict
    evidence: dict
    context: dict
    answer: str
    plan: dict
    changes: dict
    diff: str
    verification: dict
    verdict: dict
    status: str
    attempts: int
    failures: list[str]
    meter: dict
    question: str


def ordered(plan,job):
    items={f.path:f for f in plan.files}
    if len({p.casefold() for p in items})!=len(plan.files):
        raise ValueError("Duplicate assignment")
    for path,f in items.items():
        if any(p not in items and p not in job.files for p in f.needs):
            raise ValueError("Missing dependency for "+path)
        if job.mode=="Build":
            if (test_file(path) and path in job.files or test_file(path)!=(f.owner=="tests")
                or PurePosixPath(path).name in {"conftest.py","sitecustomize.py","usercustomize.py","pytest.py"}
                or not re.fullmatch(r'[\w./ -]+\.(py|[cm]?[jt]sx?|html|css|md|sql)',path)
                or any(part.startswith(".") or part.endswith((" ",".")) for part in path.split("/"))
                or any(p.lower()==path.lower() and p!=path for p in job.files)):
                raise ValueError("Unsafe or protected assignment "+path)
    if job.mode=="Build":
        TeamJob.model_validate({**job.model_dump(),"files":{**job.files,**dict.fromkeys(items,"")}})
        if not any(test_file(p) for p in items) or not any(not test_file(p) for p in items):
            raise ValueError("Require implementation and new regression tests")
    order=TopologicalSorter({p:f.needs for p,f in items.items()}).static_order()
    return {**plan.model_dump(),"files":[items[p].model_dump() for p in order if p in items]}


def clarification(raw):
    try:
        obj=json.loads(raw)
    except ValueError:
        return ""
    if isinstance(obj,dict) and set(obj)=={"question"} and isinstance(obj["question"],str):
        return obj["question"].strip()[:600]
    return ""


def validate_owner(path, body, original):
    """Keep test assignments out of implementation modules and retain their API."""
    def symbols(text):
        return {node.name for node in ast.parse(text,path).body
                if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef))}
    before=symbols(original)
    after=symbols(body)
    if any(n.startswith(("test_","Test")) for n in after-before):
        raise ValueError("Test definitions belong in the separate tests assignment")
    if before and not after.intersection(before):
        raise ValueError("Existing module definitions disappeared. Preserve the implementation.")


def validate_test(path, body, implementations):
    if not path.endswith(".py"):
        return
    tree=ast.parse(body,path)
    defs=(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)
    names={node.name for p,src in implementations.items() if p.endswith(".py") and not test_file(p)
           for node in ast.parse(src,p).body if isinstance(node,defs)}
    duplicates={node.name for node in tree.body if isinstance(node,defs) and node.name in names}
    if duplicates:
        raise ValueError("Test redefines implementation symbols: "+", ".join(sorted(duplicates)))
    if not any(isinstance(node,(ast.Import,ast.ImportFrom)) for node in ast.walk(tree)):
        raise ValueError("Import the real implementation")


def difference(files,changes):
    return "\n".join("".join(difflib.unified_diff(files.get(p,"").splitlines(True),
        body.splitlines(True),fromfile="a/"+p,tofile="b/"+p)) for p,body in changes.items())


def supervisor(job,budget,emit,saver):
    graph=StateGraph(State)
    budget.base = job.memory_base
    overview=f"{job.mode} · {job.stack} · focus {job.focus} · {len(job.files)} files\n"+"\n".join(job.files)[:2400]

    def meter():
        return dict(calls=budget.calls,chars=budget.chars,usage=list(budget.usage),
                    seconds=max(0,budget.deadline-time.monotonic()))

    async def prepare(s):
        request=job.task_prompt
        if len(request)>11000:
            async def summarize(d):
                text=await budget.infer("requirements","Extract concrete requirements, constraints, exact names, decisions and open questions in 800 characters.\n"+d["part"],False)
                return {"requirements":text[:1000]}
            condense=agent("requirements",summarize,["brief section"],budget,emit)
            chunks=[await condense("Extract requirements",{"part":request[i:i+18000]})
                    for i in range(0,len(request),18000)]
            request="\n".join(c["requirements"] for c in chunks)
        return {"request":request,"answers":[],"attempts":0,"failures":[],"changes":{}}

    async def intake(s):
        # A focused, read-only question can go directly to source retrieval.
        if job.mode == "Ask" and ":" in job.focus and len(s["request"]) <= 2400:
            return {"brief":dict(goal=s["request"], target_scope=[job.focus.split(":")[0]],
                                 clarity_score=1, questions=[], assumptions=[],
                                 success_criteria=["Cite the supplied source"],
                                 subtask_plan=["Locate the implementation and explain it"]),
                    "meter":meter()}
        brief=await intake_agent(overview,budget,emit)("Resolve objective and blocking decisions",
            {"request":job.history+"\nCurrent request: "+s["request"],"answers":"\n".join(s["answers"])[-5000:]})
        return {"brief":brief,"meter":meter()}

    def route(s):
        if s["brief"]["clarity_score"]<.8 or s["brief"]["questions"]:
            return "clarify" if len(s["answers"])<4 else "escalate"
        return "research"

    def clarify(s):
        questions=[s["question"]] if s.get("question") else s["brief"]["questions"]
        reply=interrupt({"kind":"questions","questions":questions})
        return {"answers":[*s["answers"],str(questions)+" "+reply],"question":"",
                "plan":{},"changes":{},"attempts":0,"failures":[]}

    async def research(s):
        data=await investigate(job,s["brief"],job.mode=="Build" and any(map(test_file,job.files)),budget,emit)
        return {k:data[k] for k in ("context","evidence")}

    def objective(s):
        return json.dumps(s["brief"],ensure_ascii=False)[:4300]+"\nUser: "+s["request"][:2200]+"\n"+"\n".join(s["answers"])[-1500:]

    async def consult(s):
        async def explain(d):
            spans = s["context"].get("spans", [])
            prompt = ("Answer directly. Cite path:line using the number before | on the exact implementation or return line. "
                      "No tools or tests ran. Label inference. If evidence is missing start with Unknown.\n"
                      + d["goal"] + "\n" + d["source"])
            text = await budget.infer("analyst",prompt,False,paths=s["context"]["paths"])
            issue = check_answer(text, spans)
            if issue in ("No checkable source citation", "Citation outside supplied source") and spans:
                focus = job.focus.split(":")[0]
                span = next((r for r in spans if r["path"] == focus), spans[0])
                lines = job.files[span["path"]].splitlines()
                snippet = "\n".join(f"{i}|{lines[i-1]}" for i in range(span["start"], span["end"]+1))
                retry = ('Use only the numbered source below. Return JSON with "answer" (short explanation) '
                         'and "line" (integer before | that supports the answer). If insufficient return {}.\n'
                         + d["goal"][:2400] + "\n" + span["path"] + "\n" + snippet)
                if len(retry) < PROMPT_LIMIT-512 and budget.calls and budget.chars > len(retry)+512:
                    raw = await budget.infer("analyst",retry,True,paths=[span["path"]])
                    try:
                        revised = cited_retry(json.loads(raw), span)
                    except ValueError:
                        revised = None
                    if revised:
                        return {"answer":revised,"status":"answered"}

            if issue:
                return {"answer":"Withheld · "+issue,"status":"needs evidence"}
            return {"answer":text,"status":"answered"}
        result = await agent("analyst",explain,["selected source","prior answers"],budget,emit)(
            s["brief"]["goal"],{"goal":s["request"]+"\n"+"\n".join(s["answers"])+"\nPrior turns: "+job.history,
                                "source":s["context"]["excerpt"]})
        return {**result,"meter":meter()}

    async def design(s):
        async def plan(d):
            prompt=('Design a concrete implementation. Return JSON only {"approach":"architecture, data contracts and failure handling","files":[{"owner":"backend","path":"exact path","purpose":"specific responsibilities and public signatures","needs":[]}],"checks":["acceptance checks"],"risks":["release and scaling concerns"]}. '
                'If a missing decision prevents a correct design instead return only {"question":"specific choice with recommendation"}. Owners backend, frontend, data, tests, operations. needs contains only exact paths of required files. No cycles. Include implementation and a NEW test file owned by tests, never overwrite tests. '
                'Build runner supports Python standard library + pytest test_*.py or Node built-ins + node:test *.test.js or *.test.ts. Use simple paths. No manifests. Avoid unnecessary files.\n'
                +job.profiles.get("architect","")[:1200]+overview+"\n"+d["goal"]+"\n"+d["source"])
            for retry in range(2):
                try:
                    raw=await budget.infer("planner",prompt,paths=s["context"]["paths"])
                    question=clarification(raw)
                    if question:
                        return {"question":question}
                    return ordered(parse(raw,Design),job)
                except ValueError as exc:
                    if retry: raise
                    prompt+="\nCorrect this validation error: "+str(exc)[:500]
        plan=await agent("planner",plan,["dependency validation","file contracts"],budget,emit)(
            s["brief"]["goal"],{"goal":objective(s),"source":s["context"]["excerpt"][:8500]})
        if plan.get("question"):
            return {"question":plan["question"],"meter":meter()}
        return {"plan":plan,"meter":meter(),"status":"planned"}

    def review(s):
        answer=interrupt({"kind":"plan","plan":s["plan"]})
        if answer=="approve":
            return {"status":"building"}
        return {"answers":[*s["answers"],"Revise plan: "+answer],"plan":{},"status":"revise"}

    async def implement(s):
        spec=s["plan"]["files"][len(s["changes"])]
        path,role=spec["path"],spec["owner"]
        sources={**job.files,**s["changes"]}
        original=job.files.get(path,"")
        if len(original)>12000:
            raise ValueError("Use Repair for targeted edits to large existing files")
        deps={p:sources[p] for p in spec["needs"]}
        async def write(d):
            rules={"tests":"Return ONLY the test module. Import the implementation from its actual module. Never redefine or paste production functions. Exercise public interfaces with concrete success, error and boundary assertions. No mocks, network, skips or hardcoded passes.",
                   "backend":"Validate inputs, preserve interfaces, handle failures and bound resource use.",
                   "frontend":"Implement accessible responsive controls, loading, empty and error states.",
                   "data":"Ensure transactional integrity, parameterized queries and safe migrations.",
                   "operations":"Document exact runtime assumptions, health checks, rollback and capacity."}
            prefix=("Produce the complete file as plain text, no fences or explanations. No placeholders. "
                +job.profiles.get({"data":"database","tests":"tester"}.get(role,role),"")[:1600]+"\n"
                +' If blocked by a material ambiguity, return only {"question":"one concrete decision with recommendation"} instead. '
                +rules[role]+" Use only standard library, pytest or node:test, and declared project dependencies.\n"
                +job.stack+"\n"+str(spec)+"\n"+d["goal"][:3200]+"\nContracts: "+str(d["contracts"])[:2500]
                +"\nExisting file:\n"+d["original"]+"\nDependencies:\n")
            correction=""
            for attempt in range(3):
                boundary="\nWrite only "+path+". "+("Only tests." if role=="tests" else "Production module only. Do not include tests or other files. Preserve unrelated code.")
                # Keep the complete original and every declared contract. Never silently
                # cut a dependency mid-expression or omit later dependencies.
                prompt=prefix+str(d["deps"])+correction+boundary
                if len(prompt)+80 > PROMPT_LIMIT:
                    raise ValueError("Declared dependencies exceed model capacity for "+path)
                raw=await budget.infer(role,prompt,False,paths=[path,*deps])
                if question:=clarification(raw):
                    return {"question":question}
                body=re.sub(r"^\x60{3}\w*\n|\n\x60{3}$","",raw.strip())+"\n"
                try:
                    if not body.strip() or "PRIVATE KEY-----" in body:
                        raise ValueError("Invalid generated source")
                    if path.endswith(".py"):
                        ast.parse(body,path)
                    if role!="tests" and path.endswith(".py") and any(f["owner"]=="tests" for f in s["plan"]["files"]):
                        validate_owner(path,body,original)
                    if role=="tests":
                        validate_test(path,body,d["deps"])
                    return {"path":path,"changes":{path:body},"length":len(body)}
                except (ValueError,SyntaxError) as exc:
                    if attempt==2: raise
                    correction="\nRegenerate this file. Prior output rejected: "+str(exc)[:500]
                    await emit("revision",agent=role,reason=correction)
        out=await agent(role,write,["read dependencies","stage "+path],budget,emit)(
            spec["purpose"],dict(goal=objective(s),deps=deps,original=original,contracts=[f for f in s["plan"]["files"] if f["path"] in spec["needs"]]))
        if out.get("question"):
            return {"question":out["question"],"meter":meter()}
        return {"changes":{**s["changes"],**out["changes"]}}

    async def verify(s):
        report=await verifier_agent(job,budget,emit)("Run and compare test suites",
            {"baseline":s["evidence"],"changes":s["changes"]})
        if not (report["cases"].keys()-s["evidence"]["cases"].keys()):
            report.update(passed=False,tail=report["tail"]+"\nNo new test collected")
        return {"verification":report,"diff":difference(job.files,s["changes"]),"verdict":{}}

    async def audit(s):
        verdict=await critic_agent(budget,emit)("Inspect coverage, correctness and test integrity",
            dict(request=objective(s),changes=s["changes"],diff=s["diff"],delta=s["verification"],new_tests=True))
        return {"verdict":verdict,"meter":meter()}

    async def repair(s):
        paths=[p for p in s["changes"] if not test_file(p)]
        failure=s["verdict"].get("critique") or s["verification"]["tail"]
        if failure in s["failures"]:
            return {"status":"blocked"}
        try:
            result=await patch_agent({**job.files,**s["changes"]},budget,emit,"repair")("Correct the observed defect",
            dict(paths=paths,request="ONLY editable paths: "+str(paths)+"\n"+objective(s),context="\n".join(p+"\n"+s["changes"][p] for p in paths)[:14000],
                 failure=failure,feedback=str(s["failures"])[-1400:]))
        except ValueError as exc:
            return {"status":"blocked","verdict":{"verdict":"block","critique":failure+" · "+str(exc)[:180]}}
        return {"changes":{**s["changes"],**result["changes"]},"attempts":s["attempts"]+1,"failures":[*s["failures"],failure]}

    def approve(s):
        answer=interrupt({"kind":"patch","diff":s["diff"],"verification":s["verification"],"verdict":s["verdict"]})
        return {"status":"approved" if answer=="approve" else "discarded"}

    def retry(s):
        return "repair" if s["attempts"]<job.max_retries else "escalate"

    for fn in (prepare,intake,clarify,research,consult,design,review,implement,verify,audit,repair,approve):
        graph.add_node(fn.__name__,fn)
    graph.add_node("escalate",lambda s:{"status":"blocked"})
    graph.add_edge(START,"prepare")
    graph.add_edge("prepare","intake")
    graph.add_conditional_edges("intake",route)
    graph.add_edge("clarify","intake")
    graph.add_edge("research","consult" if job.mode=="Ask" else "design")
    def next_step(s,default):
        if s.get("question"):
            return "clarify" if len(s["answers"])<4 else "escalate"
        return default

    graph.add_conditional_edges("design",lambda s:next_step(s,END if job.mode=="Plan" else "review"))
    graph.add_conditional_edges("review",lambda s:"implement" if s["status"]=="building" else "intake")
    graph.add_conditional_edges("implement",lambda s:next_step(s,"verify" if len(s["changes"])==len(s["plan"]["files"]) else "implement"))
    graph.add_conditional_edges("verify",lambda s:"audit" if s["verification"]["passed"] else retry(s))
    graph.add_conditional_edges("audit",lambda s:{"approve":"approve","block":"escalate","revise":retry(s)}[s["verdict"]["verdict"]])
    graph.add_conditional_edges("repair",lambda s:"verify" if s["status"]!="blocked" else "escalate")
    for node in ("consult","approve","escalate"):
        graph.add_edge(node,END)
    return graph.compile(checkpointer=saver)
