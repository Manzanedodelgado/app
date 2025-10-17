require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const makeWASocket = require('@whiskeysockets/baileys').default;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3001;
const API_KEY = process.env.API_KEY;
const AUTH_STATE_PATH = process.env.AUTH_STATE_PATH || './session';

if (!API_KEY) {
  console.error('FATAL: API_KEY not set');
  process.exit(1);
}

let sock = null;
let lastQr = null; // data URL base64
let lastQrAt = 0;
let connection = 'disconnected';
let isInit = false;
let reconnectTimer = null;

function log(...args) { console.log('[wa-gateway]', ...args); }

const authMiddleware = (req, res, next) => {
  const key = req.header('x-api-key');
  if (!key || key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

app.use(authMiddleware);

async function initSocket() {
  if (isInit) return;
  isInit = true;

  if (!fs.existsSync(AUTH_STATE_PATH)) {
    fs.mkdirSync(AUTH_STATE_PATH, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_STATE_PATH);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ['RG Dentapp', 'Chrome', '1.0.0'],
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection: conn, lastDisconnect, qr } = u;

    if (qr) {
      try {
        lastQr = await QRCode.toDataURL(qr);
        lastQrAt = Date.now();
        log('QR updated');
      } catch (e) {
        log('QR generation error', e.message);
      }
    }

    if (conn) {
      connection = conn;
      log('Connection state:', conn);
    }

    if (conn === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      log('Socket closed. code=', code, 'reconnect=', shouldReconnect);
      if (shouldReconnect) {
        // cleanup & re-init after small delay
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          isInit = false;
          initSocket().catch((e) => log('re-init failed', e.message));
        }, 2000);
      } else {
        // logged out: clear session, require new QR
        try {
          fs.rmSync(AUTH_STATE_PATH, { recursive: true, force: true });
        } catch {}
        lastQr = null;
      }
    }
  });

  sock.ev.on('messages.upsert', (m) => {
    const msg = m?.messages?.[0];
    if (!msg) return;
    log('Incoming message from', msg.key.remoteJid);
  });
}

// status
app.get('/status', async (req, res) => {
  try {
    await initSocket();
    return res.json({
      status: connection,
      hasQR: !!lastQr,
      lastQrAt,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// qr
app.get('/qr', async (req, res) => {
  try {
    await initSocket();
    if (!lastQr) {
      return res.json({ qr: null, note: 'No QR available yet. Keep polling.' });
    }
    return res.json({ qr: lastQr, generatedAt: lastQrAt });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// send text message
app.post('/send', async (req, res) => {
  try {
    await initSocket();
    const { to, message } = req.body || {};
    if (!to || !message) return res.status(400).json({ error: 'Missing to or message' });
    if (connection !== 'open') return res.status(409).json({ error: 'WhatsApp not connected' });

    const jid = `${String(to).replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const result = await sock.sendMessage(jid, { text: message });
    return res.json({ ok: true, result });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, async () => {
  log(`WA Gateway listening on ${PORT}`);
  await initSocket();
});
