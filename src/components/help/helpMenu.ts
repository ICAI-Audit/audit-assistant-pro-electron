type HelpMenuApi = { onOpenHelpCentre?: (listener: () => void) => () => void } | undefined;

/**
 * Help > Help Centre in the application menu (T-126) opens the Help Centre screen. Returns the unsubscribe
 * function, or a no-op where the bridge is missing (tests, a browser preview).
 */
export function subscribeHelpMenu(api: HelpMenuApi, open: () => void): () => void {
  const unsubscribe = api?.onOpenHelpCentre?.(open);
  return typeof unsubscribe === 'function' ? unsubscribe : () => {};
}
