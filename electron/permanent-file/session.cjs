'use strict';

// Idle limit for Permanent File changes and exports (PAF step 2.3, OD-16): after 30 minutes
// without a Permanent File request they need a new sign-in. Reading and preview go on.

const IDLE_MS = 30 * 60 * 1000;
const lastSeen = new Map();

function markSignedIn(userId) {
  if (userId) lastSeen.set(userId, Date.now());
}

// Returns true when the action may go on. An expired session stays expired until sign-in.
function touch(userId, protectedAction, time = Date.now()) {
  const last = lastSeen.get(userId);
  const expired = last !== undefined && time - last > IDLE_MS;
  if (expired) return !protectedAction;
  lastSeen.set(userId, time);
  return true;
}

const READ_ACTIONS = /^(list|history|entity|compareHistory)$|\.(list|schema|overview|client|portfolio|asOf|get)$/;
const isProtected = (request) => (request.action === 'download' ? request.purpose === 'export' : !READ_ACTIONS.test(request.action));

module.exports = { IDLE_MS, isProtected, markSignedIn, touch };
