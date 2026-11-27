import { decrypt } from './crypt.js'

const root = new URL(self.registration.scope)
const appRoot = new URL('app/', root)

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function requestSession(client, id) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(null), 3_000)
    function finish(session) {
      clearTimeout(timer)
      channel.port1.close()
      if (session?.id === id && session.key && session.files) resolve(session)
      else reject(new Error('Dashboard is locked'))
    }
    channel.port1.onmessage = ({ data }) => finish(data)
    client.postMessage({ type: 'energy-unlock-session', id }, [channel.port2])
  })
}

async function serve(url) {
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
  const locked = () => new Response('Open the dashboard from its password page.', { status: 401, headers })
  const route = url.pathname.slice(appRoot.pathname.length)
  const match = /^([0-9a-f]{48})\/(.*)$/.exec(route)
  if (!match) return locked()
  const [, id, assetPath] = match

  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const unlockPages = windows.filter(client => {
    const page = new URL(client.url)
    return page.origin === root.origin && [root.pathname, `${root.pathname}index.html`].includes(page.pathname)
  })
  const session = await Promise.any(unlockPages.map(client => requestSession(client, id))).catch(() => null)
  if (!session) return locked()

  let name
  try {
    name = decodeURIComponent(assetPath) || 'index.html'
  } catch {
    return new Response('Invalid file path.', { status: 400, headers })
  }
  const file = Object.hasOwn(session.files, name) ? session.files[name] : null
  if (!file) return new Response('File not found.', { status: 404, headers })

  try {
    const response = await fetch(new URL(`payload/${file.id}.bin`, root))
    if (!response.ok) throw new Error(`Encrypted file returned ${response.status}`)
    const clear = await decrypt(session.key, new Uint8Array(await response.arrayBuffer()), name)
    let body = file.gzip ? new Blob([clear]).stream().pipeThrough(new DecompressionStream('gzip')) : clear
    // Vite emits the app base in entry points and JS/CSS asset URLs. Include
    // the unlock token in these URLs so another tab's bare app path stays locked.
    if (file.type.startsWith('text/')) {
      const text = await new Response(body).text()
      body = text.replaceAll(appRoot.pathname, `${appRoot.pathname}${id}/`)
    }
    if (file.type.startsWith('text/html')) {
      headers['Content-Security-Policy'] = "connect-src 'self'; font-src 'self'; base-uri 'none'"
    }
    return new Response(body, { headers: { ...headers, 'Content-Type': file.type } })
  } catch (error) {
    console.error('Could not load an encrypted dashboard file', error)
    return new Response('Could not load the dashboard file.', { status: 502, headers })
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method === 'GET' && url.origin === appRoot.origin && url.pathname.startsWith(appRoot.pathname)) {
    event.respondWith(serve(url))
  }
})
