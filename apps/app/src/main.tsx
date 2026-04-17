import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryProvider } from './components/query-provider';
import { ThemeProvider } from './components/theme-provider';
import { Toaster } from './components/ui/toaster';
import { I18nProvider } from './i18n';
import { router } from './router';
import './styles/globals.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element in index.html');

createRoot(rootEl).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <QueryProvider>
          <RouterProvider router={router} />
          <Toaster />
        </QueryProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
