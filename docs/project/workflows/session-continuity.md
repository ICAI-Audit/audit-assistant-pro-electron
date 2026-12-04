# Resume and close a coding session

## When to use

Use at every new coding session, context reset, agent switch, task close, and before committing or pushing.

## Read before acting

Read AGENTS.md, project README, PRODUCT_CONTEXT, CURRENT_STATUS, NEXT_TASKS and SESSION_HANDOFF. Read Git status, branch and recent history. Compare the checkout to the recorded baseline. Read only the feature and workflow detail relevant to the task.

## Procedure

1. Identify the explicit user request, selected task ID and affected feature IDs. Separate current facts, proposed changes and unresolved decisions.

2. Check for user changes and overlapping work. Preserve it. Reconcile changed source with stale notes before editing. Do not reset a working tree or infer the next task is authorised merely because it heads the backlog.

3. State the intended result, binding constraints and validation. If blocked, complete independent authorised work and record the exact missing input.

4. At close, update relevant features, status, task state, decisions and latest handoff. Record exact passed, failed and skipped commands and the first executable next action.

5. Run npm run docs:check. For an agent-switch smoke test, ask a fresh client to recover architecture, prototype gaps, failed install and next task from files without giving it the answers.

## Before a commit or push

1. Inspect the branch, upstream, working tree and index. Identify and preserve other people's staged and unstaged work; commit only the requested changes. If the intended upstream is unclear, ask the user.
2. Fetch the configured upstream and compare both commit histories. If upstream has advanced, inspect its changes and integrate them before committing or pushing, using a fast-forward or a non-destructive merge as appropriate. Do not rewrite existing commits, force-push, reset, overwrite local changes or push without authorization. If a safe integration cannot proceed, stop and explain the blocker.
3. Check for conflicts between upstream, local commits and the intended staged/unstaged changes. Use a non-destructive merge preview where available, and inspect overlapping paths; a clean preview of committed trees does not prove that uncommitted edits or behavior are conflict-free. Resolve conflicts only when safe and in scope, preserve both sides, then rerun the checks relevant to the combined changes. Never commit or push unresolved conflicts.
4. Review the exact staged diff and its whitespace, and write an informative commit subject and body describing the actual changes and their purpose. Include required attribution. Recheck upstream before a later push, and report the commit, checks, remaining local work and any unresolved divergence.

## Required result

A current handoff and a concise result identifying outcome, validation and remaining limits. Do not mark human UAT or cross-client loading complete from a link check.

## Shared records

Use the [project index](../README.md), [task template](../templates/TASK.md) and [handoff template](../templates/HANDOFF.md). Follow [shared instructions](../../../AGENTS.md).
