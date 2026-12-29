const { app, BrowserWindow, protocol, net, session } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'mathverse',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
app.setName('MathVerse')
function launch() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#101216',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.loadURL('mathverse://local/index.html')
}
app.whenReady().then(() => {
  const root = path.join(__dirname, 'dist')
  protocol.handle('mathverse', async (request) => {
    const u = new URL(request.url)
    const name = path.resolve(root, '.' + decodeURIComponent(u.pathname))
    if (u.host !== 'local' || !name.startsWith(root + path.sep)) return new Response(null, { status: 404 })
    const res = await net.fetch(pathToFileURL(name).href)
    // Cross-origin isolation gives the speech worker WebAssembly threads (a much faster natural voice).
    const headers = new Headers(res.headers)
    headers.set('Cross-Origin-Opener-Policy', 'same-origin')
    headers.set('Cross-Origin-Embedder-Policy', 'credentialless')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  })
  session.defaultSession.setPermissionRequestHandler((_, __, deny) => deny(false))
  session.defaultSession.webRequest.onBeforeRequest(({ url }, done) => {
    const u = new URL(url)
    const allow =
      (u.protocol === 'file:' && decodeURIComponent(u.pathname).startsWith(root + path.sep)) ||
      ['mathverse:', 'data:', 'blob:'].includes(u.protocol) ||
      (u.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) &&
        u.pathname === '/api/chat')
    done({ cancel: !allow })
  })
  launch()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) launch()
  })
})
app.on('window-all-closed', () => app.quit())
