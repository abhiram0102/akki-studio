from langgraph.graph import StateGraph, START, END
from .state import HarnessState
from .nodes import nodes_for


def after_verify(s):
    if s["verification"]["passed"]:
        return "finalize_eval" if s["mode"]=="eval" else "human_approval"
    if s["stop"] or s["retry_count"]>=s["max_retries"]:
        return "escalate"
    return "diagnose_failure"


def build(job, saver, usage=None):
    graph = StateGraph(HarnessState)
    for name, fn in nodes_for(job, usage).items():
        graph.add_node(name,fn)
    def commit_patch(state):
        # The client owns the working tree. Only release the verified overlay.
        if state.get("approval_status") != "approved" or not state["verification"]["passed"]:
            raise ValueError("Missing approval or failed checks")
        return {"final_status":"fixed", "changes":state["changes"]}

    graph.add_node("commit_patch",commit_patch)
    graph.add_node("finalize_eval",lambda s: {"final_status":"fixed"})
    graph.add_edge(START,"ingest_evidence")
    graph.add_conditional_edges("ingest_evidence",lambda s:"escalate" if s["stop"] else "localize_fault")
    graph.add_edge("localize_fault","pack_context")
    graph.add_conditional_edges("pack_context",lambda s:"escalate" if s["stop"] else
        "generate_answer" if s["mode"]=="explain" else "generate_patch" if s.get("plan") else "plan_fix")
    graph.add_edge("plan_fix","generate_patch")
    graph.add_conditional_edges("generate_patch",lambda s:"escalate" if s["stop"] else "sandbox_verify")
    graph.add_conditional_edges("sandbox_verify",after_verify)
    graph.add_conditional_edges("diagnose_failure",lambda s:"pack_context" if s.get("groups") else "localize_fault" if s["new_symbols"] else "generate_patch")
    graph.add_conditional_edges("human_approval",lambda s:"commit_patch" if s["approval_status"]=="approved" else "escalate")
    for name in ("commit_patch","escalate","generate_answer","finalize_eval"):
        graph.add_edge(name,END)
    return graph.compile(checkpointer=saver)
