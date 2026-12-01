import * as React from 'react';

// A statutory reference such as "92(2)(m)" or "37(2)(a)" may otherwise break between ")(" when a
// heading wraps. Presentation only: the text is unchanged, each reference just stays on one line.
const REFERENCE = /(\S*\(\S*\)\S*)/;

export function KeepRefsWhole({ text }: { text: React.ReactNode }): JSX.Element {
  if (typeof text !== 'string') return <>{text}</>;
  return (
    <>
      {text.split(REFERENCE).map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="whitespace-nowrap">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
