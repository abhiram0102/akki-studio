import {parseExpression,parse} from '@babel/parser'

export function calculate(source){
 if(!source||source.length>300)throw Error('Provide up to 300 characters of arithmetic')
 function value(n){
  if(n.type==='NumericLiteral')return n.value
  if(n.type==='UnaryExpression'&&n.operator==='-')return -value(n.argument)
  if(n.type==='BinaryExpression'){
   const a=value(n.left),b=value(n.right)
   switch(n.operator){
    case '+':return a+b
    case '-':return a-b
    case '*':return a*b
    case '/':return a/b
    case '**':return a**b
    case '%':return a%b
   }
  }
  throw Error('Arithmetic only. Use ** for powers.')
 }
 const result=value(parseExpression(source))
 if(!Number.isFinite(result))throw Error('Non-finite result')
 return String(result)
}

export function inspectUI(files,path){
 const source=files[path]
 if(!Object.hasOwn(files,path)||!source||!/[.](html|[cm]?[jt]sx?)$/i.test(path))throw Error('Select a HTML, JS or TS file')
 const html=/\.html$/i.test(path)
 const scripts=html?[...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/ig)].map(m=>m[1]).filter(v=>v.trim()):[source]
 for(const code of scripts)parse(code,{sourceType:'unambiguous',plugins:['jsx','typescript']})
 return JSON.stringify({syntaxChecked:scripts.length,assets:html?[...source.matchAll(/(?:src|href)=["']([^"']+)/gi)].map(m=>m[1]).slice(0,15):[],
  requests:scripts.flatMap(s=>[...s.matchAll(/fetch\s*\(([^,\n)]{1,100})/g)].map(m=>m[1])).slice(0,20),scope:'Static inspection only. Test rendered behavior separately.'})
}

export async function runSQL(text,execute,signal){
 if(!text.trim()||text.length>5000)throw Error('Supply SQLite statements up to 5000 characters.')
 const script=`import sqlite3, json, sys
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
sql=json.load(sys.stdin)["sql"]
statement=""
for c in sql+";":
    statement+=c
    if c==";" and sqlite3.complete_statement(statement):
        result=db.execute(statement)
        if result.description:
            print(json.dumps(result.fetchmany(20),default=str))
        statement=""
print("SQLite integrity:",db.execute("PRAGMA integrity_check").fetchone()[0])`
 const res=await execute({files:{'inspect_sql.py':script},mode:'script',module:'inspect_sql.py',input:{sql:text}},signal)
 if(!res.ok)throw Error(res.log.slice(-1000))
 return res.log.slice(0,1500)
}
