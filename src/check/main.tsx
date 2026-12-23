import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import './check.css'
import CheckApp from './CheckApp.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CheckApp />
  </StrictMode>,
)
