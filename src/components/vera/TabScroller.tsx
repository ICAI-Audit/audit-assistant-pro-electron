import { ReactNode, useEffect, useRef, useState } from 'react';

/**
 * Presentation only: a tab track that scrolls sideways when it cannot fit, with a fade at each edge that has more
 * (styled by `.ta-tabscroll` in the Tax Audit / VERA Tools theme).
 */
export function TabScroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  return (
    <div className="ta-tabscroll" data-left={edges.left} data-right={edges.right}>
      <div ref={ref} className="ta-tabscroll-inner">
        {children}
      </div>
    </div>
  );
}
