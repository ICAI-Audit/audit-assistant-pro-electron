import { describe, expect, it } from 'vitest';
import { ASSIGNMENT_EXISTS, TAX_AUDIT_EXISTS, assignmentSaveMessage, isDuplicateAssignment } from './engagementErrors';

const RAW = { message: 'UNIQUE constraint failed: engagements.client_id, engagements.financial_year, engagements.engagement_type' };

describe('assignment save messages', () => {
  it('a duplicate tax audit says so in plain words', () => {
    expect(isDuplicateAssignment(RAW)).toBe(true);
    const text = assignmentSaveMessage(RAW, 'tax', 'Failed to create engagement');
    expect(text).toBe(TAX_AUDIT_EXISTS);
    expect(text).not.toMatch(/UNIQUE|constraint/i);
  });

  it('a duplicate of another type says so without the database text', () => {
    expect(assignmentSaveMessage(RAW, 'statutory', 'x')).toBe(ASSIGNMENT_EXISTS);
    expect(assignmentSaveMessage({ message: "UNIQUE constraint failed: index 'ux_engagements_client_year_type'" }, undefined, 'x')).toBe(ASSIGNMENT_EXISTS);
  });

  it('other raw database text is replaced; plain messages pass through', () => {
    expect(assignmentSaveMessage({ message: 'NOT NULL constraint failed: engagements.name' }, 'tax', 'Failed to create engagement')).toBe('Failed to create engagement');
    expect(assignmentSaveMessage({ message: 'You do not have permission to do this.' }, 'tax', 'x')).toBe('You do not have permission to do this.');
    expect(assignmentSaveMessage(null, 'tax', 'Failed to create engagement')).toBe('Failed to create engagement');
    expect(isDuplicateAssignment({ message: 'UNIQUE constraint failed: clients.pan' })).toBe(false);
  });

  it('fix round 1 (M-10): only the client, year and type rule is a duplicate assignment, and the words name it', () => {
    expect(TAX_AUDIT_EXISTS).toBe('A tax audit already exists for this client and financial year.');
    expect(isDuplicateAssignment({ message: 'UNIQUE constraint failed: engagements.id' })).toBe(false);
    expect(assignmentSaveMessage({ message: 'UNIQUE constraint failed: engagements.id' }, 'tax', 'Failed to create engagement')).toBe('Failed to create engagement');
  });
});
