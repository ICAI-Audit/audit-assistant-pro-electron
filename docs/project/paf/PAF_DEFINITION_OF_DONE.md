# PAF definition of done

Project-wide rules remain in [AGENTS.md](../../../AGENTS.md) and [testing](../TESTING.md); this adds the module criteria.

## Feature

1. Requirement documented in the [matrix](PAF_REQUIREMENT_TRACEABILITY_MATRIX.md). 2. Matches approved scope. 3. Database change documented and safely migrated. 4. Backend validation. 5. Backend authorisation. 6. Audit events. 7. UI complete. 8. Error states. 9. Unit tests pass. 10. Integration tests pass. 11. Existing functions still work. 12. Professional mapping recorded. 13. No unapproved feature. 14. Documentation updated. 15. Limitations disclosed.

## Release (all required)

Approved features implemented; no open critical or high defect; existing functionality preserved; migration and rollback proven on an old-version fixture; security tests pass; backup restored into an isolated location including encryption recovery; professional mappings confirmed by the domain reviewer; exclusions respected; installed package checked on Windows; owner acceptance recorded; limitations published.

The module is not "production ready" while any critical security, migration, evidence-preservation or recovery issue is open. Passing tests are not professional certification or UAT.
