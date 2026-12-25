// Figures of Settings → Usage.
/** "$12.40"; below a cent "< $0.01". */
export const cost = (usd: number) => (usd < 0.01 ? '< $0.01' : `$${usd.toFixed(2)}`)
/** "940", "12k", "3.4M". */
export const tokens = (n: number) => (n < 1000 ? String(n) : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`)
