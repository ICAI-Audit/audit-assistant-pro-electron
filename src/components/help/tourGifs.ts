import { tourById, tourFileName } from '@/lib/moduleTours';

// Vite bundles each GIF into dist/assets and gives its URL; nothing is fetched from outside the app.
const GIF_URLS = import.meta.glob('../../assets/help-tours/*.gif', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Bundled URL of a tour's GIF, or undefined when this build does not carry it. */
export function tourGifUrl(id: string): string | undefined {
  const tour = tourById(id);
  if (!tour) return undefined;
  const name = tourFileName(tour);
  const key = Object.keys(GIF_URLS).find((path) => path.endsWith(`/${name}`));
  return key ? GIF_URLS[key] : undefined;
}

/**
 * The GIF's URL with a play counter: a fresh query string makes Chromium start the animation from its first step
 * instead of showing it mid-way.
 */
export function tourPlayUrl(id: string, playKey: number): string | undefined {
  const base = tourGifUrl(id);
  return base ? `${base}${base.includes('?') ? '&' : '?'}play=${playKey}` : undefined;
}
