import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import ProjectorWindow from './ProjectorWindow'
import './styles/theme.css'

const params = new URLSearchParams(window.location.search)
const projectorRecordingId = params.get('projector') ? Number(params.get('recordingId')) : null

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {projectorRecordingId !== null ? <ProjectorWindow recordingId={projectorRecordingId} /> : <App />}
  </React.StrictMode>
)
