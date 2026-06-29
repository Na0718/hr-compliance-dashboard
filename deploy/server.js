const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Data helpers ──
function readData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    }
  } catch (e) { console.error('Read error:', e.message); }
  // Default empty state
  return {
    snapshots: {},
    activeWeekKey: '',
    knownTypes: [],
    knownRoles: [],
    knownOwners: [],
    knownModules: [],
    notifications: [],
    lastModified: 0,
    submitterName: ''
  };
}

function writeData(data) {
  data.lastModified = Date.now();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// ── API Endpoints ──

// GET full state
app.get('/api/state', (req, res) => {
  const data = readData();
  res.json(data);
});

// POST save full state (called on any data change)
app.post('/api/save', (req, res) => {
  const current = readData();
  const body = req.body;
  
  // Client sends its expected lastModified to detect conflicts
  if (body._expectedVersion && current.lastModified && body._expectedVersion < current.lastModified) {
    return res.json({ success: false, conflict: true, serverData: current });
  }

  // Merge known sets
  if (body.knownTypes) current.knownTypes = [...new Set([...current.knownTypes, ...body.knownTypes])];
  if (body.knownRoles) current.knownRoles = [...new Set([...current.knownRoles, ...body.knownRoles])];
  if (body.knownOwners) current.knownOwners = [...new Set([...current.knownOwners, ...body.knownOwners])];
  if (body.knownModules) current.knownModules = [...new Set([...current.knownModules, ...body.knownModules])];

  // Update snapshots
  if (body.snapshots) current.snapshots = body.snapshots;
  if (body.activeWeekKey !== undefined) current.activeWeekKey = body.activeWeekKey;
  if (body.submitterName !== undefined) current.submitterName = body.submitterName;

  writeData(current);
  res.json({ success: true, lastModified: current.lastModified });
});

// POST submit updates → creates notification entry
app.post('/api/submit', (req, res) => {
  const current = readData();
  const { tab, items, submitter, weekKey, summary } = req.body;

  // Save the data snapshot too
  if (req.body.snapshots) current.snapshots = req.body.snapshots;
  if (req.body.activeWeekKey !== undefined) current.activeWeekKey = req.body.activeWeekKey;
  if (req.body.submitterName) current.submitterName = req.body.submitterName;

  // Add notification
  const notif = {
    id: Date.now(),
    time: new Date().toISOString(),
    tab: tab || 'unknown',
    submitter: submitter || '匿名',
    weekKey: weekKey || '',
    itemCount: (items || []).length,
    summary: summary || '',
    read: false
  };
  current.notifications = current.notifications || [];
  current.notifications.unshift(notif);
  // Keep max 200 notifications
  if (current.notifications.length > 200) current.notifications = current.notifications.slice(0, 200);

  writeData(current);
  res.json({ success: true, lastModified: current.lastModified, notification: notif });
});

// POST known value append (for real-time collaboration on known sets)
app.post('/api/known', (req, res) => {
  const current = readData();
  const { key, value } = req.body;
  if (!key || !value) return res.json({ success: false, error: 'Missing key or value' });
  
  const setKey = 'known' + key.charAt(0).toUpperCase() + key.slice(1);
  if (current[setKey] !== undefined) {
    if (!current[setKey].includes(value)) {
      current[setKey].push(value);
      current[setKey].sort();
      writeData(current);
    }
  }
  res.json({ success: true, lastModified: current.lastModified });
});

// Poll for changes
app.get('/api/poll', (req, res) => {
  const current = readData();
  const since = parseInt(req.query.since) || 0;
  
  if (current.lastModified > since) {
    res.json({ changed: true, data: current, lastModified: current.lastModified });
  } else {
    res.json({ changed: false, lastModified: current.lastModified });
  }
});

// Mark notifications as read
app.post('/api/notifications/read', (req, res) => {
  const current = readData();
  (current.notifications || []).forEach(n => n.read = true);
  writeData(current);
  res.json({ success: true });
});

// Reset all data
app.post('/api/reset', (req, res) => {
  const empty = {
    snapshots: {},
    activeWeekKey: '',
    knownTypes: [],
    knownRoles: [],
    knownOwners: [],
    knownModules: [],
    notifications: [],
    lastModified: 0,
    submitterName: ''
  };
  writeData(empty);
  res.json({ success: true, lastModified: 0 });
});

app.listen(PORT, () => {
  console.log(`HR Compliance Board server running on port ${PORT}`);
});
