import { decrypt, unlockKey } from './crypt.js'

const root = new URL('./', document.baseURI)
const workerURL = new URL('worker.js?v=2', root)
const form = document.querySelector('form')
const passwordInput = form.querySelector('input')
const submit = form.querySelector('button')
const status = form.querySelector('[role="status"]')
let session

if (!navigator.serviceWorker || !crypto.subtle) {
  submit.disabled = true
  status.textContent = 'Open this site over HTTPS in a browser with service workers enabled.'
} else {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'energy-unlock-session' && event.source?.scriptURL === workerURL.href) {
      const credentials = session?.id === event.data.id ? session : null
      event.ports[0]?.postMessage(credentials)
    }
  })
}

async function fetchFile(name) {
  const response = await fetch(new URL(name, root), { cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not load ${name}`)
  return response
}

async function activateWorker() {
  const registration = await navigator.serviceWorker.register(workerURL, { type: 'module' })
  const worker = [registration.installing, registration.waiting, registration.active].find(candidate => candidate?.scriptURL === workerURL.href)
  if (!worker) throw new Error('The dashboard service worker is unavailable')
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('The dashboard service worker did not activate')), 15_000)
    function finish(error) {
      clearTimeout(timer)
      worker.removeEventListener('statechange', onState)
      if (error) reject(error)
      else resolve()
    }
    function onState() {
      if (worker.state === 'activated') finish()
      if (worker.state === 'redundant') finish(new Error('The dashboard service worker could not start'))
    }
    worker.addEventListener('statechange', onState)
    onState()
  })
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  submit.disabled = true
  status.textContent = 'Unlocking…'
  const password = passwordInput.value
  passwordInput.value = ''
  try {
    const [config, manifest] = await Promise.all([
      fetchFile('config.json').then(response => response.json()),
      fetchFile('manifest.bin').then(response => response.arrayBuffer()),
    ])
    const key = await unlockKey(password, config)
    let files
    try {
      const decoded = await decrypt(key, new Uint8Array(manifest), 'manifest')
      files = JSON.parse(new TextDecoder().decode(decoded))
    } catch {
      status.textContent = 'That password could not unlock the dashboard.'
      return
    }
    await activateWorker()
    const id = Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('')
    session = { id, key, files }

    const dashboard = document.createElement('iframe')
    dashboard.title = 'Energy Simulator dashboard'
    dashboard.src = new URL(`app/${id}/`, root)
    document.body.replaceChildren(dashboard)
  } catch (error) {
    console.error(error)
    status.textContent = 'The dashboard could not load. Reload and try again.'
  } finally {
    submit.disabled = false
    passwordInput.focus()
  }
})
