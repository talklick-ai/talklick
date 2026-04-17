import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '../theme-provider';

export function Toaster() {
  const { theme } = useTheme();
  return <SonnerToaster theme={theme} position="top-right" />;
}
