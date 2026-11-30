import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Register offline-first Service Worker for Airplane Mode asset caching
try {
  registerSW({ immediate: true });
} catch {
  // Gracefully continue if Service Worker registration is restricted by host container
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
