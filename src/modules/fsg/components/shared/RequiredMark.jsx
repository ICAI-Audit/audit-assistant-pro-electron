import React from 'react'

// The red asterisk of a field that must be filled.
export default function RequiredMark() {
  return <span className="fsg-required text-red-600 font-bold" title="Required" aria-label="required">*</span>
}
