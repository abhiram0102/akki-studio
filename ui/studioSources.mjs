import evidence from '../api/harness/evidence.py'
import multifault from '../api/harness/multifault.py'
import localization from '../api/harness/localization.py'
import knowledge from '../api/harness/knowledge.py'
import memory from '../api/routers/memory.py'
// Explicit allowlist of API source shipped with Explore Studio.
import main from '../api/main.py'
import request_trace from '../api/request_trace.py'
import python_studio from '../api/python_studio.py'
import reference from '../api/reference.py'
import assistant from '../api/routers/assistant.py'
import benchmark from '../api/routers/benchmark.py'
import provider from '../api/routers/provider.py'
import team from '../api/routers/team.py'
import agents from '../api/harness/agents.py'
import graph from '../api/harness/graph.py'
import investigation from '../api/harness/investigation.py'
import nodes from '../api/harness/nodes.py'
import slices from '../api/harness/slices.py'
import state from '../api/harness/state.py'
import supervisor from '../api/harness/supervisor.py'
import tools from '../api/harness/tools.py'

export const studioSources=Object.freeze({
  'harness/multifault.py':multifault,
  'harness/localization.py':localization,
  'routers/memory.py':memory,
  'harness/knowledge.py':knowledge,
  'main.py':main,
  'request_trace.py':request_trace,
  'python_studio.py':python_studio,
  'reference.py':reference,
  'routers/assistant.py':assistant,
  'routers/benchmark.py':benchmark,
  'routers/provider.py':provider,
  'routers/team.py':team,
  'harness/agents.py':agents,
  'harness/evidence.py':evidence,
  'harness/graph.py':graph,
  'harness/investigation.py':investigation,
  'harness/nodes.py':nodes,
  'harness/slices.py':slices,
  'harness/state.py':state,
  'harness/supervisor.py':supervisor,
  'harness/tools.py':tools,
})
