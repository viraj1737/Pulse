/**
 * PULSE desktop shell.
 * The Express API runs inside this process on an ephemeral local port,
 * so the app is self-contained — no browser, no external website.
 */

const { app: electronApp, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');

let server = null;
let mainWindow = null;

async function startServer() {
  process.env.PULSE_DATA_DIR = path.join(electronApp.getPath('userData'), 'ledger');
  const { app: expressApp, createServer } = require('../server');
  await createServer();
  return new Promise((resolve, reject) => {
    server = expressApp.listen(47832, '127.0.0.1', () => resolve(server.address().port));
    server.once('error', reject);
  });
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 940,
    minHeight: 640,
    title: 'PULSE — Money, in rhythm',
    icon: path.join(__dirname, '..', 'public', 'icon.png'),
    backgroundColor: '#0a0a0b',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      devTools: false
    }
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadURL(`http://127.0.0.1:${port}/app.html`);

  // Everything external opens in the real browser, never inside PULSE.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

if (!electronApp.requestSingleInstanceLock()) electronApp.quit();
else electronApp.whenReady().then(async () => {
  try {
    const port = await startServer();
    createWindow(port);
  } catch (err) {
    dialog.showErrorBox('PULSE could not start', String(err && err.message ? err.message : err));
    electronApp.quit();
  }
});

electronApp.on('window-all-closed', () => {
  if (server) server.close();
  electronApp.quit();
});

electronApp.on('activate', () => {
  if (mainWindow) mainWindow.show();
});
