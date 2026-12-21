// Dusk's own mark, built into the app file by Vite.
// A plain "icon-64.png" path only works when the file sits next to the
// page. In the installed app the page loads from dist/renderer, so the
// mark must travel inside the bundle. Importing it here does that.
// The bytes are copies of build/icon-64.png and build/icon-256.png.
// The build/ files themselves are unchanged.
import dusk64 from './dusk-64.png';
import dusk256 from './dusk-256.png';

export const DUSK_ICON_64 = dusk64;
export const DUSK_ICON_256 = dusk256;

export function duskIconForSize(size: number): string {
  return size <= 40 ? dusk64 : dusk256;
}
