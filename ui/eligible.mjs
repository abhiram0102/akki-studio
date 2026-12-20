const blocked=/(^|\/)(\.git|\.env[^/]*|\.ssh|\.npmrc|\.pypirc|\.venv|node_modules|credentials[^/]*|secrets?[^/]*|id_rsa|id_ed25519)(\/|$)|\.(pem|key|pfx|p12)$/i
export const eligible=(p,v)=>typeof v==='string'&&!blocked.test(p)&&!v.includes('PRIVATE KEY-----')
