import {encodeProject} from './repository.mjs'
import {isTest} from './blueprint.mjs'

const audit = `import ast, json, pathlib, sys
issues = []
for path in json.load(sys.stdin)['paths']:
    try:
        text = pathlib.Path(path).read_text(encoding='utf8')
        tree = ast.parse(text, path)
        compile(tree, path, 'exec')
    except SyntaxError as e:
        issues.append([path,e.lineno,'syntax',e.msg])
        continue
    for fn in ast.walk(tree):
        if not isinstance(fn,(ast.FunctionDef,ast.AsyncFunctionDef)):
            continue
        if any(isinstance(d,ast.Name) and d.id in ('overload','abstractmethod') for d in fn.decorator_list):
            continue
        body = fn.body[1:] if ast.get_docstring(fn) is not None else fn.body
        for stmt in body:
            if isinstance(stmt,ast.Raise) and isinstance(stmt.exc,(ast.Name,ast.Call)) and ast.unparse(stmt.exc).startswith('NotImplementedError'):
                issues.append([path,stmt.lineno,fn.name,'unimplemented operation'])
        if len(body)==1:
            stmt = body[0]
            if isinstance(stmt,ast.Pass) or isinstance(stmt,ast.Expr) and isinstance(stmt.value,ast.Constant) and stmt.value.value is Ellipsis:
                issues.append([path,fn.lineno,fn.name,'empty function'])
        for stmt in ast.walk(fn):
            if isinstance(stmt,(ast.IfExp,ast.If)) and isinstance(stmt.test,ast.Constant) and stmt.test.value is False:
                issues.append([path,stmt.lineno,fn.name,'permanently disabled code'])
print(json.dumps(issues[:12]))
`
export async function reviewSource(staged,execute,signal){
 const paths=Object.keys(staged).filter(p=>p.endsWith('.py')&&!isTest(p))
 if(!paths.length)return []
 // Parse data only. Never import a generated module during static review.
 const files=Object.fromEntries(paths.map(p=>['review/'+p,staged[p]]))
 const out=await execute({...encodeProject({...files,'audit_source.py':audit}),mode:'script',module:'audit_source.py',input:{paths:Object.keys(files)}},signal)
 if(!out.ok)throw Error(out.log||'Source review unavailable')
 return JSON.parse(out.log).map(([path,line,name,reason])=>({path:path.slice(7),line,name,reason}))
}
