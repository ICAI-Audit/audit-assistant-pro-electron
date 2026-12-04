// The authenticated VERA user behind the FSG IPC call being handled.
//
// FSG_Bharat's handlers receive only (event, ...args) and had no notion of a
// signed-in user. index.js authorises every fsg:* call and then runs the
// handler inside this context, so code deep in a handler (e.g. the
// tb_adjustment_log writes, DB-05) can record who made a change without
// changing every handler's signature. Outside an IPC call (start-up work,
// tests calling a function directly) there is no user and null is returned.

import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage()

export function runWithRequestContext(context, fn) {
  return storage.run({ userId: context?.userId ?? null }, fn)
}

export function currentUserId() {
  return storage.getStore()?.userId ?? null
}
