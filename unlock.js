import { decrypt, unlockKey } from './crypt.js'

const root = new URL('./', document.baseURI)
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
    if (event.data?.type === 'energy-unlock-session' && event.source?.scriptURL === new URL('worker.js', root).href) {
      event.ports[0]?.postMessage(session ?? null)
    }
  })
}

async function fetchFile(name) {
  const response = await fetch(new URL(name, root), { cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not load ${name}`)
  return response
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
    await navigator.serviceWorker.register(new URL('worker.js', root), { type: 'module' })
    await navigator.serviceWorker.ready
    session = { key, files }

    const dashboard = document.createElement('iframe')
    dashboard.title = 'Energy Simulator dashboard'
    dashboard.src = new URL('app/', root)
    document.body.replaceChildren(dashboard)
  } catch (error) {
    console.error(error)
    status.textContent = 'The dashboard could not load. Reload and try again.'
  } finally {
    submit.disabled = false
    passwordInput.focus()
  }
})
