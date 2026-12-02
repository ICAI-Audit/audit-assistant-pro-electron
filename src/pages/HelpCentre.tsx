import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CirclePlay, Maximize2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Chip, PageHeader, Panel, PanelFooter, PanelHeader, VeraPage } from '@/components/vera/layout';
import { tourPlayUrl } from '@/components/help/tourGifs';
import {
  MODULE_TOURS,
  TOUR_GROUPS,
  adjacentTour,
  tourById,
  tourDuration,
  tourLength,
  tourNumber,
  toursInGroup,
} from '@/lib/moduleTours';
import { cn } from '@/lib/utils';

/**
 * Help Centre (T-126): every module tour in one place. The list on the left follows the left menu's stages; the
 * chosen tour plays large on the right. `?tour=<id>` opens a given tour (the header's Help window links here).
 */
export default function HelpCentre() {
  const [params, setParams] = useSearchParams();
  const tour = tourById(params.get('tour')) ?? MODULE_TOURS[0];
  // A new value restarts the GIF from its first step.
  const [playKey, setPlayKey] = useState(1);
  // The same tour scaled to the window, for smaller screens.
  const [enlarged, setEnlarged] = useState(false);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const choose = (id: string) => {
    setParams({ tour: id }, { replace: true });
    setPlayKey((key) => key + 1);
  };

  // Keep the chosen tour in view in the list when Previous / Next moves past the visible part.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [tour.id]);

  const url = tourPlayUrl(tour.id, playKey);
  const previous = adjacentTour(tour.id, -1);
  const next = adjacentTour(tour.id, 1);

  return (
    <VeraPage className="animate-fade-in" data-testid="help-centre">
      <PageHeader title="Help Centre">
        <Chip tone="primary">{MODULE_TOURS.length} module tours</Chip>
        <p className="text-sm text-muted-foreground">
          Animated tours of every module. Press <kbd className="rounded border bg-muted px-1.5 font-sans text-xs font-semibold">F1</kbd>{' '}
          or <span className="font-medium text-foreground">Help</span> on any screen for the tour of that screen.
        </p>
      </PageHeader>

      <Panel className="min-h-0 flex-1 overflow-hidden">
        <div className="grid min-h-0 flex-1 grid-cols-[290px_minmax(0,1fr)]">
          <nav
            className="flex min-h-0 flex-col gap-3 overflow-y-auto scrollbar-thin border-r bg-muted/40 p-3"
            aria-label="Module tours"
            data-testid="help-centre-list"
          >
            {TOUR_GROUPS.map((group) => (
              <div key={group.id} className="flex flex-col gap-0.5">
                <p className="flex items-center gap-2 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="h-1.5 w-1.5 rounded-[2px]" style={{ background: group.color }} aria-hidden="true" />
                  {group.label}
                </p>
                {toursInGroup(group.id).map((item) => {
                  const active = item.id === tour.id;
                  return (
                    <button
                      key={item.id}
                      ref={active ? activeRef : undefined}
                      type="button"
                      onClick={() => choose(item.id)}
                      aria-current={active ? 'true' : undefined}
                      data-testid={`help-tour-${item.id}`}
                      className={cn(
                        'flex min-h-9 items-center gap-2.5 rounded-md border-l-[3px] border-transparent px-2.5 py-1.5 text-left text-sm leading-5 text-foreground/80 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active && 'border-primary bg-primary/10 font-semibold text-primary hover:bg-primary/10',
                      )}
                    >
                      <span
                        className={cn(
                          'w-6 shrink-0 text-xs font-semibold tabular-nums',
                          active ? 'text-primary' : 'text-muted-foreground',
                        )}
                      >
                        {tourNumber(item)}
                      </span>
                      <span className="min-w-0 flex-1">{item.title}</span>
                      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{tourLength(item)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <section className="flex min-h-0 min-w-0 flex-col" aria-label={`Tour of ${tour.title}`}>
            <PanelHeader
              icon={CirclePlay}
              tone="primary"
              title={
                <span data-testid="help-centre-title">
                  {tourNumber(tour)} {tour.title}
                </span>
              }
              subtitle={`Tour ${tour.order} of ${MODULE_TOURS.length} · ${tour.steps} steps · ${tourDuration(tour)} · repeats on its own`}
              actions={
                url && (
                  <Button variant="outline" size="sm" onClick={() => setEnlarged(true)} data-testid="help-centre-enlarge">
                    <Maximize2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Enlarge
                  </Button>
                )
              }
            />
            <div className="min-h-0 flex-1 bg-muted/30 p-4">
              <div className="relative h-full w-full">
                {url ? (
                  <img
                    key={`${tour.id}-${playKey}`}
                    src={url}
                    alt={`Animated tour of ${tour.title}: ${tour.steps} steps`}
                    className="absolute inset-0 m-auto max-h-full max-w-full rounded-md border bg-card shadow-sm"
                    data-testid="help-centre-image"
                  />
                ) : (
                  <p className="p-6 text-sm text-muted-foreground">The tour for {tour.title} is not included in this build.</p>
                )}
              </div>
            </div>
            <PanelFooter>
              <Button variant="outline" size="sm" onClick={() => choose(previous.id)} title={`Previous: ${previous.title}`}>
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                Previous
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPlayKey((key) => key + 1)} data-testid="help-centre-restart">
                <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Restart
              </Button>
              <Button size="sm" onClick={() => choose(next.id)} title={`Next: ${next.title}`} data-testid="help-centre-next">
                Next
                <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
              <span className="ml-auto text-xs text-muted-foreground">
                Example data only: Demo Industries Private Limited, FY 2024-25.
              </span>
            </PanelFooter>
          </section>
        </div>
      </Panel>

      <Dialog open={enlarged && Boolean(url)} onOpenChange={setEnlarged}>
        <DialogContent className="w-auto max-w-[96vw] gap-2 p-3 pt-9" data-testid="help-centre-enlarged">
          <DialogTitle className="sr-only">Tour of {tour.title}, enlarged</DialogTitle>
          <DialogDescription className="sr-only">
            {tour.steps} steps, {tourDuration(tour)}. Press Escape to return to the Help Centre.
          </DialogDescription>
          <img
            src={url}
            alt={`Animated tour of ${tour.title}: ${tour.steps} steps`}
            className="block h-auto max-h-[88vh] w-auto max-w-[calc(96vw-1.5rem)] rounded-md border"
          />
        </DialogContent>
      </Dialog>
    </VeraPage>
  );
}
