import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CirclePlay } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MODULE_TOURS, tourById, tourFileName, tourForPath, tourMinutes } from '@/lib/moduleTours';

// Vite bundles each GIF into dist/assets and gives its URL; nothing is fetched from outside the app.
const GIF_URLS = import.meta.glob('../../assets/help-tours/*.gif', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

function gifUrl(id: string): string | undefined {
  const tour = tourById(id);
  if (!tour) return undefined;
  const name = tourFileName(tour);
  const key = Object.keys(GIF_URLS).find((path) => path.endsWith(`/${name}`));
  return key ? GIF_URLS[key] : undefined;
}

/**
 * Header button that plays the animated tour of the module on screen (T-114).
 * F1 opens it too. The tour list lets the user watch any other module's tour.
 */
export function ModuleTourHelp() {
  const { pathname } = useLocation();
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
  const base = gifUrl(tour.id);
  // A fresh query string makes Chromium start the animation again instead of showing it mid-way.
  const url = base ? `${base}${base.includes('?') ? '&' : '?'}play=${playKey}` : undefined;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground hover:text-foreground"
        onClick={show}
        title={`Module tour: ${current.title} (F1)`}
        aria-label={`Module tour: ${current.title}`}
        data-testid="module-tour-button"
      >
        <CirclePlay className="h-5 w-5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(1180px,94vw)] gap-3" data-testid="module-tour-dialog">
          <DialogHeader>
            <DialogTitle>Module tour: {tour.title}</DialogTitle>
            <DialogDescription>
              {tour.steps} steps, about {tourMinutes(tour)} min. The tour repeats on its own; each step shows for
              about seven seconds. Example data only: Demo Industries Private Limited, FY 2024-25.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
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
                    {String(item.order).padStart(2, '0')}. {item.title}
                    {item.id === current.id ? ' (this screen)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
