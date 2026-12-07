import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { subscribeHelpMenu } from './helpMenu';

/** Listens for the application menu's Help > Help Centre item (T-126); renders nothing. Mounted once inside the router. */
export function HelpMenuBridge() {
  const navigate = useNavigate();
  useEffect(
    () => subscribeHelpMenu(typeof window !== 'undefined' ? window.electronAPI : undefined, () => navigate('/help')),
    [navigate],
  );
  useEffect(() => window.electronAPI?.onOpenAbout?.(() => navigate('/about')), [navigate]);
  return null;
}
