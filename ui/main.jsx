import React from 'react'
import {createRoot} from 'react-dom/client'
import 'reactflow/dist/style.css'
import './python.css'
import './requests.js'
import Repository from './Repository.jsx'
const files={'main.py':'import json, sys\n\ndef run(state):\n    return state\n\nif __name__ == "__main__":\n    print(json.dumps(run(json.load(sys.stdin))))\n'}
createRoot(document.getElementById('root')).render(<Repository initial={files} studioFiles={files} name="Untitled" visible/>)
