import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {Capacitor} from '@capacitor/core';
import App from './App.tsx';
import './index.css';
import 'leaflet/dist/leaflet.css';

// Tag native mobile WebView early so CSS disables heavy GPU backdrop-filter blurs
if (typeof document !== 'undefined' && Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('platform-native');
  if (Capacitor.getPlatform() === 'android') {
    document.documentElement.classList.add('platform-android-native');
  }
}

// Guard against unhandled promise rejections from background/network plugins
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    console.warn('[APEC ERP] Handled async rejection:', event.reason);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
