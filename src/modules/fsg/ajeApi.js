// Renderer side of the AJE (Year-End Adjustment Entry) storage.
//
// NOT CONNECTED YET. Where AJE records are kept, and how posting feeds the existing adjustment path, needs a change to the
// protected main-process file electron/fsg/index.js (and the IPC authorisation list) that the owner has not approved; the
// proposal is in docs/project/AJE_STORAGE_PROPOSAL.md. Until then none of the fsgApi methods below exist, `available()` is false,
// and the Pass AJE dialog shows its fields and checks but cannot save or post.
//
// When the storage is approved these methods are the only thing to connect: each one is a call('aje:...') in api.js with the
// argument shapes the dialog already sends:
//   list(tbId)                    -> [entry]           (entry shape: utils/aje.js)
//   saveDraft(payload)            -> entry             (creates or updates a Draft)
//   post(payload)                 -> entry             (creates or posts; assigns the number; feeds the adjustments)
//   reverse(id, { date })         -> { original, reversal }
//   remove(id)                    -> void              (a Draft only)
//   carry(fromTbId, toTbId)       -> { copied }        ("Import and keep AJEs": copies the posted entries to the new version)
import { fsgApi } from './api.js'

const has = (name) => typeof fsgApi[name] === 'function'

export const ajeApi = {
  available: () => has('ajeList') && has('ajePost') && has('ajeSaveDraft') && has('ajeReverse') && has('ajeDelete'),
  list: (tbId) => fsgApi.ajeList(tbId),
  saveDraft: (payload) => fsgApi.ajeSaveDraft(payload),
  post: (payload) => fsgApi.ajePost(payload),
  reverse: (id, opts) => fsgApi.ajeReverse(id, opts),
  remove: (id) => fsgApi.ajeDelete(id),
  canCarry: () => has('ajeCarry'),
  carry: (fromTbId, toTbId) => fsgApi.ajeCarry(fromTbId, toTbId),
}

export const AJE_NOT_CONNECTED = 'AJE storage is not connected yet, so an entry cannot be saved or posted from here. Everything else on this form works.'
