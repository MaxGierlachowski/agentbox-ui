// The desktop app's copy of the web build (npm run web): its page may frame the HTML preview's own scheme
// (src-tauri/src/html_frame.rs, ADR 0044), and nothing else. The browser build keeps frame-src 'none'.
//   node scripts/frame-csp.mjs <dir>
import fs from 'node:fs'
import path from 'node:path'

const file = path.join(path.resolve(process.argv[2] || 'dist-web'), 'index.html')
const html = fs.readFileSync(file, 'utf8')
const from = `<meta http-equiv="Content-Security-Policy" content="frame-src 'none'" />`
const to = `<meta http-equiv="Content-Security-Policy" content="frame-src agentbox-frame:" />`
if (html.split(from).length !== 2) throw new Error(`frame-csp: expected exactly one ${from} in ${file}`)
fs.writeFileSync(file, html.replace(from, to))
console.log(`frame-csp: ${path.relative(process.cwd(), file)} → frame-src agentbox-frame:`)
