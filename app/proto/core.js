// The prototype's shared state: the dashboard bundle and the app bundle both read and change it.
// Also a stand-in for location and history, so the app's router never touches the page's real address.
;(() => {
  const KEY = 'agentbox-prototype-1'
  const FIRST = ['amber', 'bright', 'calm', 'clever', 'golden', 'happy', 'lucky', 'mellow', 'polar', 'quiet', 'sunny', 'swift']
  const SECOND = ['atlas', 'badger', 'beacon', 'cedar', 'comet', 'falcon', 'garden', 'harbor', 'maple', 'otter', 'summit', 'willow']
  const pick = (a) => a[Math.floor(Math.random() * a.length)]
  const DAY = 86_400_000
  const initial = () => ({
    stage: 'signup',
    page: 'boxes',
    user: { name: '', email: 'you@example.com', via: '' },
    draft: { name: `${pick(FIRST)}-${pick(SECOND)}`, location: 'fsn1', template: 'empty' },
    box: null, // the id of the box the app shows
    boxes: [],
    people: [],
    invites: [],
    invoices: [],
    canceled: {},
    role: null,
    open: {}, // setup step -> 'done' | 'later' | 'hidden'
    data: {}, // what the person picked in each step
    chatAt: 0,
    setup: null,
    first: null,
    sample: false,
    run: 0,
  })
  const read = () => {
    try {
      return { ...initial(), ...JSON.parse(localStorage.getItem(KEY) || '{}'), setup: null }
    } catch {
      return initial()
    }
  }
  let state = read()
  const subs = new Set()
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {}
  }
  window.__proto = {
    DAY,
    get: () => state,
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
      save()
      for (const f of [...subs]) f()
    },
    sub(f) {
      subs.add(f)
      return () => subs.delete(f)
    },
    reset(patch = {}) {
      const run = state.run + 1
      state = { ...initial(), run, ...patch }
      save()
      for (const f of [...subs]) f()
    },
    newName: () => `${pick(FIRST)}-${pick(SECOND)}`,
  }

  // ---------- address and history of the app inside the page ----------
  const entries = [{ state: null, url: '/' }]
  let at = 0
  const parse = (url) => new URL(url, `https://agentbox.local${entries[at].url}`)
  const loc = {
    get href() { return parse('').href },
    set href(_) {},
    get pathname() { return parse('').pathname },
    get search() { return parse('').search },
    get hash() { return parse('').hash },
    origin: 'https://agentbox.local', protocol: 'https:', host: 'agentbox.local', hostname: 'agentbox.local', port: '',
    assign() {}, replace() {}, reload() {},
    toString() { return parse('').href },
  }
  const path = (url) => { const u = parse(url ?? ''); return u.pathname + u.search + u.hash }
  window.__loc = loc
  window.__hist = {
    get state() { return entries[at].state },
    get length() { return entries.length },
    scrollRestoration: 'auto',
    pushState(s, _, url) { const p = path(url); entries.splice(at + 1); entries.push({ state: s, url: p }); at = entries.length - 1 },
    replaceState(s, _, url) { entries[at] = { state: s, url: path(url) } },
    go(n) {
      const to = Math.min(entries.length - 1, Math.max(0, at + n))
      if (to === at) return
      setTimeout(() => { at = to; window.dispatchEvent(new PopStateEvent('popstate', { state: entries[at].state })) }, 0)
    },
    back() { this.go(-1) },
    forward() { this.go(1) },
  }
})()
