const { execFile } = require('node:child_process');
const path = require('node:path');

const executable = process.resourcesPath && __dirname.includes('app.asar')
  ? path.join(process.resourcesPath, 'pulse-assistant')
  : path.join(__dirname, '../../native/pulse-assistant');
let busy = false;

function localOnly(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    && (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host)
    && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
}

exports.status = (req, res) => {
  if (!localOnly(req) || process.platform !== 'darwin') return res.json({ ready: false });
  execFile(executable, ['--status'], { timeout: 4000 }, (err, out) =>
    res.json({ ready: !err && out.trim() === 'ready' }));
};

exports.answer = (req, res) => {
  if (!localOnly(req) || !req.is('application/json')) return res.sendStatus(403);
  const { question, summary } = req.body || {};
  if (typeof question !== 'string' || !question.trim() || question.length > 1200 ||
      typeof summary !== 'string' || summary.length > 8000) return res.sendStatus(400);
  if (busy) return res.sendStatus(429);
  busy = true;
  const child = execFile(executable, [], { timeout: 55000, maxBuffer: 32768 }, (err, out) => {
    busy = false;
    if (err || !out.trim() || out.trim() === 'unavailable') return res.sendStatus(503);
    res.json({ answer: out.trim() });
  });
  child.stdin.on('error', () => {});
  child.stdin.end('Ledger summary\n' + summary + '\nQuestion\n' + question);
};
