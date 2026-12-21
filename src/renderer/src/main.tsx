import { invoke } from '@tauri-apps/api/core'
import { Caption } from './desktop'
import './styles/desktop.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/index.css'

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
    <Caption />
  </StrictMode>
)

requestAnimationFrame(() =>
  requestAnimationFrame(() => void invoke('request', { op: 'ready', args: [] }))
)
