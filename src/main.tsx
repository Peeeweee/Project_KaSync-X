import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { restoreLatestAutosave, startSessionPersistence } from './session/sessionManager';
import { registerServiceWorker } from './pwa/registerServiceWorker';

let stopSessionPersistence = () => {};

// StrictMode removed: it double-invokes effects in dev which causes
// NotReadableError on the webcam (device briefly in use during cleanup/remount)
void restoreLatestAutosave().catch(error => {
  console.warn('Project restore was unavailable:', error);
}).then(() => {
  stopSessionPersistence = startSessionPersistence();
  registerServiceWorker();
  createRoot(document.getElementById('root')!).render(<App />);
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => stopSessionPersistence());
}
