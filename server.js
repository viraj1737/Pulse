/**
 * PULSE server entry point.
 *
 * Exports the Express app so it can run standalone (`npm start`) or be
 * embedded inside the Electron desktop application (`npm run electron`).
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase } = require('./src/config/db');
const apiRoutes = require('./src/routes/api');

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/app', (req, res) => res.sendFile(path.join(__dirname, 'public', 'app.html')));
app.use('/api', apiRoutes);
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

let ready = null;
function createServer() {
  if (!ready) ready = initDatabase().then(() => app);
  return ready;
}

module.exports = { app, createServer, PORT };

if (require.main === module) {
  createServer().then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`\n======================================================`);
      console.log(`PULSE API & Web App running on:`);
      console.log(`  Local: http://localhost:${PORT}`);
      console.log(`======================================================\n`);
    });
  }).catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
