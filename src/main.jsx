import React from 'react'
import ReactDOM from 'react-dom/client'
import Root from './Root.jsx'
import { DevicePrefsProvider } from './store/SettingsContext.jsx'
import { ToastProvider } from './store/ToastContext.jsx'
import { AuthProvider } from './store/AuthContext.jsx'
import { removeLegacyDatabase } from './lib/db.js'
import { registerServiceWorker } from './lib/pwa.js'
import './index.css'

removeLegacyDatabase()
registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <DevicePrefsProvider>
      <ToastProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </ToastProvider>
    </DevicePrefsProvider>
  </React.StrictMode>,
)
