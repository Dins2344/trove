import { release } from 'node:os'
import type { BrowserWindowConstructorOptions } from 'electron'

/** Solid stand-in for the glass. Matches `--solid` in styles.css. */
const OPAQUE_FOG = '#2b3037'

/** Windows 11 22H2, the first build where DWM draws acrylic for any window. */
const ACRYLIC_BUILD = 22621

/**
 * The real system acrylic where Windows has it, a solid grey where it does not.
 *
 * The renderer only paints a translucent tint, so it needs no knowledge of
 * which one is behind it.
 */
export function glassOptions(): BrowserWindowConstructorOptions {
  const build = process.platform === 'win32' ? Number(release().split('.')[2]) : 0
  return build >= ACRYLIC_BUILD
    ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000' }
    : { backgroundColor: OPAQUE_FOG }
}
