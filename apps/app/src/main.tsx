import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './components/theme-provider';
import { QueryProvider } from './components/query-provider';
import { Toaster } from './components/ui/toaster';
import { router } from './router';
import './styles/globals.css';

createRoot(document.getElementById('root')!).render(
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
