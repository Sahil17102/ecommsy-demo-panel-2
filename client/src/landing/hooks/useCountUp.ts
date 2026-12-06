import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { animate } from "framer-motion";

/**
 * Counts from 0 → `target` once the element scrolls into view.
 * Returns a ref to attach and the current formatted display value.
 */
export function useCountUp(target: number, decimals = 0, duration = 1.6) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!inView) return;
    const controls = animate(0, target, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setValue(latest),
    });
    return () => controls.stop();
  }, [inView, target, duration]);

  return { ref, display: value.toFixed(decimals) };
}
