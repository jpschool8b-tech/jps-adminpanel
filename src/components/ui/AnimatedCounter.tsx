import { useEffect, useRef, useState } from 'react';

interface AnimatedCounterProps {
  value: number | null;
  suffix?: string;
  durationMs?: number;
}

export function AnimatedCounter({ value, suffix = '', durationMs = 650 }: AnimatedCounterProps) {
  const [display, setDisplay] = useState<number>(value ?? 0);
  const prevRef = useRef<number>(0);

  useEffect(() => {
    if (value === null || Number.isNaN(value)) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const from = prevRef.current;
    const to = value;
    if (from === to) {
      setDisplay(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevRef.current = to;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  if (value === null) return <span>—</span>;
  return (
    <span className="tabular-nums">
      {display.toLocaleString()}
      {suffix}
    </span>
  );
}
