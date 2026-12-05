import { describe, expect, it } from 'vitest'
import { userErrorMessage } from '../../../../electron/fsg/shared/userError.js'

describe('userErrorMessage: an FSG refusal on screen never shows SQL (T-141 closing round)', () => {
  it('the closed-assignment guard: only its sentence', () => {
    const err = new Error('A closed assignment holds files for this adjustment entry, so it cannot be deleted. Reopen the assignment first.\nSQL: DELETE FROM tb_aje WHERE id = $1')
    expect(userErrorMessage(err)).toBe('A closed assignment holds files for this adjustment entry, so it cannot be deleted. Reopen the assignment first.')
    expect(userErrorMessage(err)).not.toMatch(/SQL|tb_aje|DELETE/)
  })
  it('a Windows line ending, a plain message and a non-error value', () => {
    expect(userErrorMessage(new Error('Only a Draft can be deleted.\r\nSQL: SELECT 1'))).toBe('Only a Draft can be deleted.')
    expect(userErrorMessage(new Error('Entry not found.'))).toBe('Entry not found.')
    expect(userErrorMessage('Refused.')).toBe('Refused.')
  })
})
