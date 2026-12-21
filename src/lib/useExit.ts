import { useEffect, useRef, useState } from 'react';

/** Keep a closing surface mounted for its exit animation, then unmount it. */
export function useExit(open: boolean, closeMs = 160) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      setMounted(true);
      setClosing(false);
      return undefined;
    }
    if (!mounted) return undefined;
    setClosing(true);
    timer.current = setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, closeMs);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [open, closeMs]);

  return { mounted, closing };
}
