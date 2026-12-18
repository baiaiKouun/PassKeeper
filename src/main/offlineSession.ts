import { app, session } from 'electron'

function isAllowedDevUrl(url: string): boolean {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!devUrl) return false
  const wsPrefix = devUrl.startsWith('https://')
    ? devUrl.replace(/^https:/, 'wss:')
    : devUrl.replace(/^http:/, 'ws:')
  return url.startsWith(devUrl) || url.startsWith(wsPrefix)
}

/** Blocks all network protocols and permission requests; only local dev server traffic is allowed in development. */
export function configureOfflineSession(): void {
  const ses = session.defaultSession

  ses.webRequest.onBeforeRequest((details, callback) => {
    const protocol = (() => {
      try {
        return new URL(details.url).protocol
      } catch {
        return ''
      }
    })()
    const networkProtocols = ['http:', 'https:', 'ws:', 'wss:', 'ftp:']
    if (networkProtocols.includes(protocol)) {
      if (!app.isPackaged && isAllowedDevUrl(details.url)) {
        callback({})
        return
      }
      callback({ cancel: true })
      return
    }
    callback({})
  })

  ses.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  ses.setPermissionCheckHandler(() => false)

  const withSpellChecker = ses as unknown as { setSpellCheckerEnabled?: (enabled: boolean) => void }
  if (typeof withSpellChecker.setSpellCheckerEnabled === 'function') {
    withSpellChecker.setSpellCheckerEnabled(false)
  }
}

/** Denies new windows, external navigation and webview attachment for every webContents. */
export function installWebContentsGuards(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event, url) => {
      const devUrl = process.env['ELECTRON_RENDERER_URL']
      const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith('file://')
      if (!allowed) event.preventDefault()
    })
    contents.on('will-attach-webview', (event) => {
      event.preventDefault()
    })
  })
}
