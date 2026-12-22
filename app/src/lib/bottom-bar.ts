// The phone and tablet bottom bar (ADR 0015 plugins, ADR 0044): the four home tabs stay put; the last tab, "More",
// opens a sheet with the home tabs that sit there (Artifacts) and then every plugin tab. It is always there, because
// the sheet is never plugins only. Pure, so node --test checks it (test/bottom-bar.test.ts).

type TabLike = { id: string; label: string; plugin?: string; more?: boolean }

/** The tabs of the bar, and those of the More sheet: home tabs marked `more` first, then the plugin tabs. */
export function splitBottomBar<T extends TabLike>(tabs: T[]): { main: T[]; more: T[]; plugins: T[] } {
  const plugins = tabs.filter((x) => !!x.plugin)
  return { main: tabs.filter((x) => !x.plugin && !x.more), more: [...tabs.filter((x) => !x.plugin && x.more), ...plugins], plugins }
}

/** The context line of a sheet row: the plugin's name, only where one plugin brings more than one tab. */
export function pluginTabHints<T extends TabLike>(tabs: T[], names: Record<string, string>): Record<string, string | undefined> {
  const count = new Map<string, number>()
  for (const x of tabs) if (x.plugin) count.set(x.plugin, (count.get(x.plugin) || 0) + 1)
  return Object.fromEntries(tabs.map((x) => [x.id, x.plugin && (count.get(x.plugin) || 0) > 1 ? names[x.plugin] || x.plugin : undefined]))
}
