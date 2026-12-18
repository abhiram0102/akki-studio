import {encodeProject} from './repository.mjs'

// Exercise the real callable in an independent worker. Never stage the probe.
const probe = `import importlib, io, json, os, sys, tempfile
from pathlib import Path
from wsgiref.util import setup_testing_defaults
params = json.load(sys.stdin)
module, name = params['entry'].split(':')
with tempfile.TemporaryDirectory() as tmp:
    os.environ['DB_PATH'] = os.path.join(tmp,'probe.sqlite')
    expected = Path('index.html').read_bytes()
    application = getattr(importlib.import_module(module),name)
    env = {'REQUEST_METHOD':'GET', 'PATH_INFO':'/', 'wsgi.input':io.BytesIO(b'')}
    setup_testing_defaults(env)
    payload = bytearray()
    statuses = []
    def response(status,headers,exc_info=None):
        if not status.startswith('200 ') or not isinstance(headers,list):
            raise ValueError('Expected GET / status 200 and WSGI header list')
        if not any(k.lower()=='content-type' and v.lower().startswith('text/html') for k,v in headers):
            raise ValueError('GET / must return text/html')
        statuses.append(status)
        return payload.extend
    result = application(env,response)
    try:
        for part in result:
            payload.extend(part)
    finally:
        if hasattr(result,'close'):
            result.close()
    if not statuses or payload != expected:
        raise ValueError('HomepageMismatch: GET / must read and serve index.html bytes from disk, not embedded HTML')
    for asset in params['assets']:
        if asset.encode() not in expected:
            raise ValueError('Missing asset link in index.html: '+asset)
        env['PATH_INFO'] = '/'+asset
        payload.clear()
        def check_asset(status,headers,exc_info=None):
            mime = dict((k.lower(),v) for k,v in headers).get('content-type','').lower()
            if not status.startswith('200 ') or ('javascript' if asset.endswith('.js') else 'text/css') not in mime:
                raise ValueError('Invalid HTTP route or media type for '+asset)
            return payload.extend
        result=application(env,check_asset)
        try:
            for part in result:
                payload.extend(part)
        finally:
            if hasattr(result,'close'):
                result.close()
        if payload!=Path(asset).read_bytes():
            raise ValueError('Served asset differs from source: '+asset)
    print('GET / matches index.html', *params['assets'])
`
export async function checkHomepage(files,entry,execute,signal){
 let module='studio_home_check.py'
 while(Object.hasOwn(files,module))module='_'+module
 const out=await execute({...encodeProject({...files,[module]:probe}),mode:'script',module,input:{entry,assets:Object.keys(files).filter(p=>/^[^/]+\.(js|css)$/.test(p))}},signal)
 return {ok:out.ok===true&&out.log.includes('GET / matches index.html'),log:out.log.slice(-850)}
}
