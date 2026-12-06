// T-141 closing round: what an FSG refusal may say on screen. The database client adds the statement to an error
// ("…\nSQL: DELETE FROM tb_aje …") for the log; the screen gets only the plain sentence before it, never SQL or a
// table name. A database refusal raised by a trigger (RAISE) already is a plain sentence.

/** The message of an error as the screen may show it: without the statement the database client appends. */
export function userErrorMessage(err) {
  const message = err && err.message ? err.message : String(err)
  const cut = message.search(/\r?\nSQL: /)
  return (cut >= 0 ? message.slice(0, cut) : message).trim()
}
