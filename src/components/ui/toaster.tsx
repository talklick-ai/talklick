import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '../theme-provider';

export function Toaster() {
  const { theme } = useTheme();
  return (
    <SonnerToaster
      theme={theme}
      position="bottom-right"
      richColors
      closeButton
      offset={20}
      duration={4200}
      toastOptions={{
        classNames: {
          toast: 'group rounded-lg border bg-card text-card-foreground shadow-md backdrop-blur',
          title: 'font-medium',
          description: 'text-muted-foreground',
          actionButton: 'rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground',
          cancelButton: 'rounded-md text-xs text-muted-foreground',
        },
      }}
    />
  );
}
