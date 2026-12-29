import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { MainWindow } from './MainWindow'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('#root is missing from index.html')

// One bundle serves both windows; the hash picks the view.
const isMainWindow = window.location.hash.startsWith('#/settings')

createRoot(container).render(
  <StrictMode>{isMainWindow ? <MainWindow /> : <App />}</StrictMode>
)
