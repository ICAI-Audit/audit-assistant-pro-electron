// LLPIN box (T-116): capitals, hyphen placed after the third letter, caret kept where the edit was made.
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { editLlpin } from '@/shared/clientIdentity';

export type LlpinInputProps = Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'maxLength' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
};

export const LlpinInput = React.forwardRef<HTMLInputElement, LlpinInputProps>(function LlpinInput(
  { value, onChange, placeholder = 'AAA-1234', ...props },
  ref,
) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const caret = React.useRef<number | null>(null);
  React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
  // A rejected keystroke leaves the value as it was, so React would not repaint: the caret and text are restored here.
  const [, repaint] = React.useReducer((n: number) => n + 1, 0);

  React.useLayoutEffect(() => {
    const el = inputRef.current;
    if (el && caret.current !== null && document.activeElement === el) el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  return (
    <Input
      {...props}
      ref={inputRef}
      type="text"
      autoComplete="off"
      spellCheck={false}
      placeholder={placeholder}
      value={value}
      onChange={(event) => {
        const el = event.target;
        const type = (event.nativeEvent as InputEvent).inputType ?? '';
        const edit = editLlpin(value, el.value, el.selectionStart ?? el.value.length, type.startsWith('delete'), type === 'insertText');
        caret.current = edit.caret;
        onChange(edit.value);
        repaint();
      }}
    />
  );
});
