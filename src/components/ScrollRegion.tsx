import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A box that scrolls sideways inside its card when its content (a wide table) does not fit.
 * Only while it actually scrolls does it become a labelled, focusable region, so keyboard
 * users can scroll it with the arrow keys; otherwise it adds no extra tab stop.
 */
export function ScrollRegion({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const check = () => setScrolls(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(check);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    check();
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`table-scroll${className ? ` ${className}` : ""}`}
      {...(scrolls ? { tabIndex: 0, role: "region", "aria-label": `${label}, scrol opzij voor meer` } : {})}
    >
      {children}
    </div>
  );
}
