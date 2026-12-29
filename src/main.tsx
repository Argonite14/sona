import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource-variable/manrope';
import './styles.css';
import App from './App';

// Remove the static boot splash now that React is taking over.
document.getElementById('boot')?.remove();

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root was not found.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Keep the production web app installable and its shell available offline.
// Native shells load bundled assets directly and manage audio natively, so a
// service worker would only add a stale-cache layer inside the WebView.
if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/';
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((error: unknown) => {
      console.warn('[Sona] Service worker registration failed; the app still works online.', error);
    });
  });
}
