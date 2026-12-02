import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MODULE_TOURS, tourById, tourForPath, tourLength, tourNumber } from '@/lib/moduleTours';
import { tourPlayUrl } from './tourGifs';

/**
 * The header's Help button (T-114, redesigned in T-120): plays the animated tour of the module on screen.
 * F1 opens it too. The tour list lets the user watch any other module's tour; the Help Centre has all of them.
 */
export function ModuleTourHelp() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const current = useMemo(() => tourForPath(pathname), [pathname]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(current.id);
  // A new value each time the window opens restarts the GIF from its first step.
  const [playKey, setPlayKey] = useState(0);

  const show = useCallback(() => {
    setSelected(current.id);
    setPlayKey((key) => key + 1);
    setOpen(true);
  }, [current.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F1' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show]);

  const tour = tourById(selected) ?? current;
  const url = tourPlayUrl(tour.id, playKey);

  const openHelpCentre = () => {
    setOpen(false);
    navigate(`/help?tour=${encodeURIComponent(tour.id)}`);
  };

  return (
    <>
      <Button
        size="sm"
        className="h-8 gap-1.5 rounded-full pl-2.5 pr-1.5 text-[13px] font-semibold shadow-sm"
        onClick={show}
        title={`Help: tour of ${current.title} (F1)`}
        aria-label={`Help: tour of ${current.title}`}
        aria-keyshortcuts="F1"
        data-testid="module-tour-button"
      >
        <CircleHelp className="h-4 w-4" aria-hidden="true" />
        Help
        <kbd
          className="ml-0.5 rounded-full bg-white/20 px-1.5 py-px font-sans text-[10.5px] font-semibold leading-4"
          aria-hidden="true"
        >
          F1
        </kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(1180px,94vw)] gap-3" data-testid="module-tour-dialog">
          <DialogHeader>
            <DialogTitle>Module tour: {tour.title}</DialogTitle>
            <DialogDescription>
              {tour.steps} steps, {tourLength(tour)} min. The tour repeats on its own. Example data only: Demo
              Industries Private Limited, FY 2024-25.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Show the tour of</span>
            <Select
              value={tour.id}
              onValueChange={(id) => {
                setSelected(id);
                setPlayKey((key) => key + 1);
              }}
            >
              <SelectTrigger className="w-[380px]" aria-label="Choose a module tour">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODULE_TOURS.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {tourNumber(item)}. {item.title}
                    {item.id === current.id ? ' (this screen)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="link"
              className="ml-auto gap-1 px-0"
              onClick={openHelpCentre}
              data-testid="module-tour-help-centre"
            >
              All tours in the Help Centre
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="overflow-hidden rounded-md border bg-muted/30">
            {url ? (
              <img
                key={`${tour.id}-${playKey}`}
                src={url}
                alt={`Animated tour of ${tour.title}: ${tour.steps} steps`}
                className="block h-auto w-full"
                data-testid="module-tour-image"
              />
            ) : (
              <p className="p-6 text-sm text-muted-foreground">The tour for {tour.title} is not included in this build.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
