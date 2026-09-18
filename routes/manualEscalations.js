const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const db = require('./db');
const sql = require('mssql');

const router = express.Router();
const dataDir = path.join(__dirname, '..', 'data');
const dataFile = path.join(dataDir, 'manual_escalations.json');

let tableEnsured = false;

// Ensure MANUAL_ESCALATIONS table exists in SQL Server
async function ensureTableExists() {
  if (tableEnsured) return;
  try {
    const pool = await db.connect();
    const query = `
      IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'MANUAL_ESCALATIONS')
      BEGIN
        CREATE TABLE MANUAL_ESCALATIONS (
          id VARCHAR(64) PRIMARY KEY,
          escalationType VARCHAR(100) NOT NULL,
          node VARCHAR(100) NOT NULL,
          platform VARCHAR(100) NOT NULL,
          severity VARCHAR(50) NOT NULL,
          tag VARCHAR(100) NULL,
          description NVARCHAR(MAX) NOT NULL,
          startAt VARCHAR(50) NOT NULL,
          reportingBy VARCHAR(100) NOT NULL,
          responsibleOfficer VARCHAR(100) NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'OPEN',
          createdAt VARCHAR(50) NOT NULL,
          updatedAt VARCHAR(50) NOT NULL
        );
      END
    `;
    await pool.request().query(query);
    tableEnsured = true;
  } catch (err) {
    console.warn('[ManualEscalations] Table check/creation deferred or falling back:', err.message);
  }
}

// Fallback JSON helpers
async function readFallbackItems() {
  try {
    const content = await fs.readFile(dataFile, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function writeFallbackItems(items) {
  try {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(dataFile, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    console.warn('[ManualEscalations] Fallback file write failed:', err.message);
  }
}

function clean(value) {
  return String(value || '').trim();
}

function itemId(item) {
  const value = item.id || item._id || item.Id || item.ID || item.manualEscalationId || item.manual_escalation_id;
  if (value && typeof value === 'object' && value.$oid) {
    return clean(value.$oid);
  }
  return clean(value);
}

// GET all active manual escalations
router.get('/', async (req, res) => {
  try {
    await ensureTableExists();
    const pool = await db.connect();
    const result = await pool.request().query(`
      SELECT id, escalationType, node, platform, severity, tag, description, startAt, reportingBy, responsibleOfficer, status, createdAt, updatedAt
      FROM MANUAL_ESCALATIONS
      WHERE status != 'CLOSED'
      ORDER BY createdAt DESC
    `);

    const items = result.recordset || [];
    // Sync fallback cache
    writeFallbackItems(items);
    return res.json(items);
  } catch (error) {
    console.warn('Manual escalations DB read error, falling back to local store:', error.message);
    try {
      const items = await readFallbackItems();
      return res.json(items.filter((item) => item.status !== 'CLOSED'));
    } catch (fallbackError) {
      console.error('Manual escalations fallback read error:', fallbackError);
      return res.status(500).json({ error: 'Unable to read manual escalations' });
    }
  }
});

// GET summary (active count and hasActive boolean)
router.get('/summary', async (req, res) => {
  try {
    await ensureTableExists();
    const pool = await db.connect();
    const result = await pool.request().query(`
      SELECT COUNT(*) AS activeCount
      FROM MANUAL_ESCALATIONS
      WHERE status != 'CLOSED'
    `);

    const activeCount = Number(result.recordset?.[0]?.activeCount ?? 0);
    return res.json({ activeCount, hasActive: activeCount > 0 });
  } catch (error) {
    console.warn('Manual escalations DB summary error, falling back to local store:', error.message);
    try {
      const items = await readFallbackItems();
      const activeCount = items.filter((item) => item.status !== 'CLOSED').length;
      return res.json({ activeCount, hasActive: activeCount > 0 });
    } catch (fallbackError) {
      console.error('Manual escalations fallback summary error:', fallbackError);
      return res.status(500).json({ error: 'Unable to read manual escalations summary' });
    }
  }
});

// POST create manual escalation
router.post('/', async (req, res) => {
  const escalationType = clean(req.body?.escalationType);
  const node = clean(req.body?.node);
  const platform = clean(req.body?.platform);
  const severity = clean(req.body?.severity);
  const tag = clean(req.body?.tag);
  const description = clean(req.body?.description);
  const startAt = clean(req.body?.startAt);
  const reportingBy = clean(req.body?.reportingBy);
  const responsibleOfficer = clean(req.body?.responsibleOfficer);

  if (!escalationType || !node || !platform || !severity || !description || !startAt || !reportingBy || !responsibleOfficer) {
    return res.status(400).json({
      error: 'Escalation type, node, platform, severity, description, start at, reporting by, and responsible officer are required',
    });
  }

  const parsedStartAt = new Date(startAt);
  if (Number.isNaN(parsedStartAt.getTime())) {
    return res.status(400).json({ error: 'Start at must be a valid date/time' });
  }

  const now = new Date().toISOString();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const item = {
    id,
    escalationType,
    node,
    platform,
    severity,
    tag,
    description,
    startAt: parsedStartAt.toISOString(),
    reportingBy,
    responsibleOfficer,
    status: 'OPEN',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await ensureTableExists();
    const pool = await db.connect();
    const request = pool.request();

    request.input('id', sql.VarChar(64), item.id);
    request.input('escalationType', sql.VarChar(100), item.escalationType);
    request.input('node', sql.VarChar(100), item.node);
    request.input('platform', sql.VarChar(100), item.platform);
    request.input('severity', sql.VarChar(50), item.severity);
    request.input('tag', sql.VarChar(100), item.tag || null);
    request.input('description', sql.NVarChar(sql.MAX), item.description);
    request.input('startAt', sql.VarChar(50), item.startAt);
    request.input('reportingBy', sql.VarChar(100), item.reportingBy);
    request.input('responsibleOfficer', sql.VarChar(100), item.responsibleOfficer);
    request.input('status', sql.VarChar(50), item.status);
    request.input('createdAt', sql.VarChar(50), item.createdAt);
    request.input('updatedAt', sql.VarChar(50), item.updatedAt);

    await request.query(`
      INSERT INTO MANUAL_ESCALATIONS (
        id, escalationType, node, platform, severity, tag, description, startAt, reportingBy, responsibleOfficer, status, createdAt, updatedAt
      ) VALUES (
        @id, @escalationType, @node, @platform, @severity, @tag, @description, @startAt, @reportingBy, @responsibleOfficer, @status, @createdAt, @updatedAt
      )
    `);

    // Synchronize to fallback JSON
    const fallbackItems = await readFallbackItems();
    fallbackItems.unshift(item);
    await writeFallbackItems(fallbackItems);

    return res.status(201).json(item);
  } catch (error) {
    console.warn('Manual escalations DB insert error, saving to local fallback store:', error.message);
    try {
      const fallbackItems = await readFallbackItems();
      fallbackItems.unshift(item);
      await writeFallbackItems(fallbackItems);
      return res.status(201).json(item);
    } catch (fallbackError) {
      console.error('Manual escalations fallback save error:', fallbackError);
      return res.status(500).json({ error: 'Unable to create manual escalation' });
    }
  }
});

// DELETE manual escalation
router.delete('/:id', async (req, res) => {
  const id = clean(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'ID is required' });
  }

  try {
    await ensureTableExists();
    const pool = await db.connect();
    const request = pool.request();
    request.input('id', sql.VarChar(64), id);

    await request.query(`DELETE FROM MANUAL_ESCALATIONS WHERE id = @id`);

    // Also remove from fallback store
    const fallbackItems = await readFallbackItems();
    const itemIndex = fallbackItems.findIndex((item) => itemId(item) === id);
    if (itemIndex !== -1) {
      fallbackItems.splice(itemIndex, 1);
      await writeFallbackItems(fallbackItems);
    }

    return res.json({ message: 'Escalation deleted successfully' });
  } catch (error) {
    console.warn('Manual escalations DB delete error, checking fallback store:', error.message);
    try {
      const fallbackItems = await readFallbackItems();
      const itemIndex = fallbackItems.findIndex((item) => itemId(item) === id);

      if (itemIndex === -1) {
        return res.status(404).json({ error: 'Escalation not found' });
      }

      fallbackItems.splice(itemIndex, 1);
      await writeFallbackItems(fallbackItems);
      return res.json({ message: 'Escalation deleted successfully' });
    } catch (fallbackError) {
      console.error('Manual escalations fallback delete error:', fallbackError);
      return res.status(500).json({ error: 'Unable to delete manual escalation' });
    }
  }
});

module.exports = router;
