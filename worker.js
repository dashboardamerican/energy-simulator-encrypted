import { decrypt } from './crypt.js'

const root = new URL(self.registration.scope)
const appRoot = new URL('app/', root)

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function requestSession(client) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(null), 3_000)
    function finish(session) {
      clearTimeout(timer)
      channel.port1.close()
      if (session?.key && session.files) resolve(session)
      else reject(new Error('Dashboard is locked'))
    }
    channel.port1.onmessage = ({ data }) => finish(data)
    client.postMessage({ type: 'energy-unlock-session' }, [channel.port2])
  })
}

async function serve(url) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const unlockPages = windows.filter(client => {
    const page = new URL(client.url)
    return page.origin === root.origin && [root.pathname, `${root.pathname}index.html`].includes(page.pathname)
  })
  const session = await Promise.any(unlockPages.map(requestSession)).catch(() => null)
  const headers = { 'Cache-Control': 'no-store' }
  if (!session) return new Response('Open the dashboard from its password page.', { status: 401, headers })

  const name = decodeURIComponent(url.pathname.slice(appRoot.pathname.length)) || 'index.html'
  const file = Object.hasOwn(session.files, name) ? session.files[name] : null
  if (!file) return new Response('File not found.', { status: 404, headers })

  try {
    const response = await fetch(new URL(`payload/${file.id}.bin`, root))
    if (!response.ok) throw new Error(`Encrypted file returned ${response.status}`)
    const clear = await decrypt(session.key, new Uint8Array(await response.arrayBuffer()), name)
    const body = file.gzip ? new Blob([clear]).stream().pipeThrough(new DecompressionStream('gzip')) : clear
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
