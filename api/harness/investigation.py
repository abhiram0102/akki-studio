"""Parallel evidence and localization with narrow dispatch payloads."""
from typing import TypedDict
from langgraph.graph import START, END, StateGraph
from langgraph.types import Send

from .agents import evidence_agent, localizer_agent


class Findings(TypedDict,total=False):
    brief: dict
    execute: bool
    evidence: dict
    context: dict


async def investigate(job,brief,execute,budget,emit):
    collect=evidence_agent(job,budget,emit)
    locate=localizer_agent(job,budget,emit)
    def dispatch(state):
        focus=job.focus.split(":")[0]
        seeds=[focus]+[p for p in state["brief"]["target_scope"] if p in job.files and p!=focus]
        return [Send("observe",{"execute":state["execute"]}),
                Send("retrieve",{"seeds":seeds,"hops":1})]

    async def observe(d):
        return {"evidence":await collect("Establish runtime evidence",d)}

    async def retrieve(d):
        return {"context":await locate("Locate the requested implementation",d)}

    graph=StateGraph(Findings)
    graph.add_node("observe",observe)
    graph.add_node("retrieve",retrieve)
    graph.add_conditional_edges(START,dispatch)
    graph.add_edge("observe",END)
    graph.add_edge("retrieve",END)
    findings=await graph.compile(checkpointer=False).ainvoke({"brief":brief,"execute":execute})
    evidence= findings["evidence"]
    frames=evidence["frames"]+evidence["capture"].get("frames",[])
    extra=[f.get("file") or f.get("path") for f in frames]
    extra=[p for p in extra if p in job.files and p not in findings["context"]["paths"]]
    if any(v!="passed" for v in evidence["cases"].values()):
        findings["context"]=await locate("Follow failing tests and symbol references",
            {"seeds":list(dict.fromkeys([*findings["context"]["paths"],*extra])),"hops":2,"cases":evidence["cases"]})
    elif extra:
        findings["context"]=await locate("Include observed frames",{"seeds":[job.focus.split(":")[0],*extra],"hops":2})
    return findings
