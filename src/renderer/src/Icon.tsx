/**
 * Windows' own icon font: Segoe Fluent Icons on 11, Segoe MDL2 Assets on 10.
 * Both use the same code points, and neither has to be bundled.
 */
const GLYPHS = {
  search: '\uE721',
  folder: '\uE8B7',
  openFolder: '\uE838',
  settings: '\uE713',
  add: '\uE710',
  remove: '\uE74D',
  refresh: '\uE72C',
  cancel: '\uE711',
  check: '\uE73E',
  warning: '\uE7BA',
  page: '\uE7C3'
} as const

export type IconName = keyof typeof GLYPHS

export function Icon({ name, size = 16 }: { name: IconName; size?: number }): React.JSX.Element {
  return (
    <span className="icon" style={{ fontSize: size }} aria-hidden="true">
      {GLYPHS[name]}
    </span>
  )
}
