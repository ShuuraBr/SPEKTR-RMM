// desktop/electron-main.js
const { app, BrowserWindow, Menu, Tray, nativeImage } = require('electron');
const path = require('path');

let mainWindow;
let tray;

const APP_URL = process.env.SPEKTR_URL || 'https://spektr.objetivaatacadista.com.br';

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: '⚡ Spektr RMM — Central Desktop',
    backgroundColor: '#01040F',
    icon: path.join(__dirname, '../frontend/public/favicon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
    autoHideMenuBar: true,
  });

  mainWindow.loadURL(APP_URL);

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
    return false;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, '../frontend/public/favicon.png');
  tray = new Tray(nativeImage.createFromPath(iconPath));
  const contextMenu = Menu.buildFromTemplate([
    { label: '⚡ Abrir Spektr RMM', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { label: '🔄 Recarregar Painel', click: () => { mainWindow.reload(); } },
    { type: 'separator' },
    { label: '❌ Sair do Spektr', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.setToolTip('Spektr RMM — Plataforma de Gerenciamento');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  createWindow();
  try { createTray(); } catch (e) {}

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
