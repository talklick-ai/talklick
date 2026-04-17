import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * `true` on macOS / iPadOS — used to render `⌘` vs `Ctrl` in keyboard hints.
 * Falls back to `false` server-side. Computed once on module load; for SPA
 * traffic the user agent doesn't change between renders.
 */
export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
