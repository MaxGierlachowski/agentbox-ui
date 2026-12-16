// The phone and tablet bottom bar (ADR 0015 plugins): the four home tabs stay put, and every plugin tab
// goes into one "Plugins" tab whose sheet lists them. Pure, so node --test checks it (test/bottom-bar.test.ts).

type TabLike = { id: string; label: string; plugin?: string }

/** The home tabs for the bar and the plugin tabs for the Plugins sheet (empty: no Plugins tab). */
export function splitBottomBar<T extends TabLike>(tabs: T[]): { main: T[]; plugins: T[] } {
  return { main: tabs.filter((x) => !x.plugin), plugins: tabs.filter((x) => !!x.plugin) }
}

/** The context line of a sheet row: the plugin's name, only where one plugin brings more than one tab. */
export function pluginTabHints<T extends TabLike>(tabs: T[], names: Record<string, string>): Record<string, string | undefined> {
  const count = new Map<string, number>()
  for (const x of tabs) if (x.plugin) count.set(x.plugin, (count.get(x.plugin) || 0) + 1)
  return Object.fromEntries(tabs.map((x) => [x.id, x.plugin && (count.get(x.plugin) || 0) > 1 ? names[x.plugin] || x.plugin : undefined]))
}
