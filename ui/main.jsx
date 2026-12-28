import React from 'react'
import {createRoot} from 'react-dom/client'
import 'reactflow/dist/style.css'
import './python.css'
import './requests.js'
import Repository from './Repository.jsx'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/newsreader/latin-400.css'
import '@fontsource/newsreader/latin-400-italic.css'
import './studio.css'
import './interior.css'
import './journey.css'
import {RepairReport} from './RepairPanel.jsx'
import {EvidenceReport} from './AgentPanel.jsx'
const evidence=new URLSearchParams(location.search).get('evidence')
const repair=new URLSearchParams(location.search).get('repair')
const files={'main.py':''}
createRoot(document.getElementById('root')).render(evidence?<EvidenceReport id={evidence}/>:repair?<RepairReport id={repair}/>:<Repository initial={files} studioFiles={files} name="Untitled" visible/>)
