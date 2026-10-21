/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · db.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Data Foundation — SQLite history layer (node:sqlite, built into Node 22+, zero native deps)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

// schema changes are only ever ADDED here (index = user_version after applying)
const MIGRATIONS = [
  // 1: original tables
  `CREATE TABLE IF NOT EXISTS packets (
     ts INTEGER, src TEXT, id INTEGER, pfrom INTEGER, pto INTEGER, port INTEGER,
     hops INTEGER, snr REAL, rssi REAL, channel INTEGER, size INTEGER, text TEXT);
   CREATE INDEX IF NOT EXISTS ix_packets_ts ON packets(ts);
   CREATE INDEX IF NOT EXISTS ix_packets_port ON packets(port);
   CREATE TABLE IF NOT EXISTS telemetry (
     ts INTEGER, num INTEGER, batt REAL, volt REAL, temp REAL, hum REAL,
     press REAL, chutil REAL, airutil REAL, uptime INTEGER);
   CREATE INDEX IF NOT EXISTS ix_tele_ts ON telemetry(ts);
   CREATE INDEX IF NOT EXISTS ix_tele_num ON telemetry(num);
   CREATE TABLE IF NOT EXISTS events (ts INTEGER, type TEXT, text TEXT);
   CREATE INDEX IF NOT EXISTS ix_events_ts ON events(ts);`,
  // 2: RF triad (noise), MQTT flag, relay node; telemetry stored with the node's uptime clock is useless
  `ALTER TABLE packets ADD COLUMN noise REAL;
   ALTER TABLE packets ADD COLUMN via_mqtt INTEGER DEFAULT 0;
   ALTER TABLE packets ADD COLUMN relay INTEGER DEFAULT 0;
   ALTER TABLE telemetry ADD COLUMN noise REAL;
   CREATE INDEX IF NOT EXISTS ix_packets_from ON packets(pfrom, ts);
   CREATE INDEX IF NOT EXISTS ix_tele_num_ts ON telemetry(num, ts);
   DELETE FROM telemetry WHERE ts < 1600000000;
   DELETE FROM packets WHERE ts < 1600000000;`,
  // 3: packet analyzer — raw payload (hex) and header fields
  `ALTER TABLE packets ADD COLUMN raw TEXT;
   ALTER TABLE packets ADD COLUMN hop_start INTEGER;
   ALTER TABLE packets ADD COLUMN hop_limit INTEGER;
   ALTER TABLE packets ADD COLUMN want_ack INTEGER;
   ALTER TABLE packets ADD COLUMN pki INTEGER;
   ALTER TABLE packets ADD COLUMN next_hop INTEGER;
   ALTER TABLE packets ADD COLUMN priority INTEGER;
   ALTER TABLE packets ADD COLUMN request_id INTEGER;
   ALTER TABLE packets ADD COLUMN reply_id INTEGER;
   ALTER TABLE packets ADD COLUMN want_response INTEGER;
   CREATE INDEX IF NOT EXISTS ix_packets_src ON packets(src, ts);`,
  // 4: topology — observed links "b heard a" (direct reception, relay, NeighborInfo, traceroute)
  `CREATE TABLE IF NOT EXISTS edges (ts INTEGER, a INTEGER, b INTEGER, snr REAL, rssi REAL, source TEXT, src TEXT);
   CREATE INDEX IF NOT EXISTS ix_edges_ts ON edges(ts);
   CREATE INDEX IF NOT EXISTS ix_edges_ab ON edges(a, b, ts);`,
  // 5: alarms with levels and acknowledge (3.2); events get an index for the journal filters
  `CREATE TABLE IF NOT EXISTS alarms (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, level TEXT, kind TEXT, num INTEGER, link TEXT, text TEXT, opened INTEGER, closed INTEGER, ack_ts INTEGER);
   CREATE INDEX IF NOT EXISTS ix_alarms_key ON alarms(key, closed);
   CREATE INDEX IF NOT EXISTS ix_events_ts ON events(ts);`,
  // 6: hourly history per network for the dashboard (3.3) — survives the cleaning of old packets
  `CREATE TABLE IF NOT EXISTS stats_hourly (hour INTEGER, net TEXT, packets INTEGER, msgs INTEGER, active INTEGER, rssi REAL, snr REAL, noise REAL, chutil REAL, airutil REAL, PRIMARY KEY (hour, net));
   CREATE INDEX IF NOT EXISTS ix_packets_ts ON packets(ts);`,
  // 7: every reception of a packet by each of our radios (3.7) — the "echo" of one packet over A–D
  `CREATE TABLE IF NOT EXISTS packet_rx (prow INTEGER, src TEXT, tms INTEGER, snr REAL, rssi REAL, noise REAL, hops INTEGER, mqtt INTEGER);
   CREATE INDEX IF NOT EXISTS ix_packet_rx ON packet_rx(prow);`,
  // 8: per-node lookups on big databases (node packets tab, timeline, habit, route, solar) — 3.8.1
  `CREATE INDEX IF NOT EXISTS ix_packets_from ON packets(pfrom, ts);
   CREATE INDEX IF NOT EXISTS ix_packets_to ON packets(pto);
   CREATE INDEX IF NOT EXISTS ix_tele_num ON telemetry(num, ts);
   CREATE INDEX IF NOT EXISTS ix_edges_ts ON edges(ts);`
];

function openDb(DATA) {
  fs.mkdirSync(DATA, { recursive: true });
  const db = new DatabaseSync(path.join(DATA, 'mesheye.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  let v = db.prepare('PRAGMA user_version').get().user_version | 0;
  // databases from 0.1.5 have the tables but user_version 0 — migration 1 is idempotent
  for (; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec('PRAGMA user_version = ' + (v + 1));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return db;
}

function prune(db, days = 30) {
  const cut = Math.floor(Date.now() / 1000) - days * 86400;
  db.prepare('DELETE FROM packets WHERE ts < ?').run(cut);
  db.prepare('DELETE FROM telemetry WHERE ts < ?').run(cut);
  db.prepare('DELETE FROM events WHERE ts < ?').run(cut);
  try { db.prepare('DELETE FROM edges WHERE ts < ?').run(cut); } catch (_) {}
  try { db.prepare('DELETE FROM packet_rx WHERE prow < (SELECT IFNULL(MIN(rowid), 9e18) FROM packets)').run(); } catch (_) {}   // empty packets table → clear all
  try { db.prepare('DELETE FROM alarms WHERE closed IS NOT NULL AND closed < ?').run(cut); } catch (_) {}
  try { db.prepare('DELETE FROM stats_hourly WHERE hour < ?').run(Math.floor(Date.now() / 1000) - 400 * 86400); } catch (_) {}
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (_) {}
}

module.exports = { openDb, prune };
