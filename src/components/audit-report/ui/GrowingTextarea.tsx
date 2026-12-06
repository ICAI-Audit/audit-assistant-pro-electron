import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { Textarea, type TextareaProps } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** A text box that grows with its text, up to 60% of the window height, then scrolls. Works controlled or not. */
export const GrowingTextarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, onInput, value, ...props }, forwardedRef) => {
    const inner = useRef<HTMLTextAreaElement | null>(null);

    const resize = useCallback(() => {
      const el = inner.current;
      if (!el) return;
      el.style.height = 'auto';
      // scrollHeight leaves out the border; without it the box is a hair short and shows a scrollbar.
      el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
    }, []);

    const setRef = useCallback(
      (node: HTMLTextAreaElement | null) => {
        inner.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef],
    );

    useEffect(() => {
      resize();
    }, [value, resize]);

    return (
      <Textarea
        ref={setRef}
        value={value}
        onInput={(event) => {
          resize();
          onInput?.(event);
        }}
        className={cn('max-h-[60vh] resize-none overflow-y-auto', className)}
        {...props}
      />
    );
  },
);
GrowingTextarea.displayName = 'GrowingTextarea';
