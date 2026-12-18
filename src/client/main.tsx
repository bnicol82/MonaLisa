import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/bricolage-grotesque';
import { App } from './App';
import { ToastProvider } from './components/Toast';
import './styles.css';
import { applyMode, printInLight, savedMode } from './theme';
import { unlockSoundOnFirstTouch } from './sound';

applyMode(savedMode());
printInLight();
unlockSoundOnFirstTouch();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
