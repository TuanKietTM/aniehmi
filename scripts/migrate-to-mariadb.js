#!/usr/bin/env node
/**
 * One-off copy of the old Turso / SQLite database into MariaDB 11.4.
 *
 * Source (one of):
 *   SOURCE_TURSO_URL=libsql://...  SOURCE_TURSO_TOKEN=...
 *   SOURCE_SQLITE_FILE=./data/anie_cms.db
 * Target: the same variables as server.js (DATABASE_URL=mysql://... or DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME).
 *
 * Steps: start server.js once against the empty MariaDB (it creates the tables), stop it,
 * then run:  node scripts/migrate-to-mariadb.js --yes
 * Everything already in the target cms_* tables is REPLACED by the source data.
 */
const mysql = require('mysql2/promise');
const path = require('path');

let createClient;
try { ({ createClient } = require('@libsql/client')); } catch (e) {
  console.error('Thiếu @libsql/client. Chạy "npm install" (không dùng --omit=dev) rồi thử lại.');
  process.exit(1);
}

// table → columns to copy (back-quoted where the name is reserved in MariaDB)
const TABLES = {
  cms_data: ['table_name', 'data'],
  cms_schemas: ['table_name', 'schema'],
  cms_settings: ['key', 'value'],
  cms_files: ['file_name', 'content_type', 'data'],
  cms_videos: ['video_id', 'file_name', 'content_type', 'data'],
  cms_users: ['id', 'email', 'name', 'password_hash', 'role', 'status', 'created_at'],
  cms_secrets: ['key', 'value']
};
const BINARY_COLS = new Set(['cms_files.data', 'cms_videos.data']);

function targetConfig() {
  const ssl = /^(1|true|yes)$/i.test(process.env.DB_SSL || '') ? { rejectUnauthorized: true } : undefined;
  if (process.env.DATABASE_URL) {
    const u = new URL(process.env.DATABASE_URL);
    return {
      host: u.hostname, port: Number(u.port) || 3306,
      user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, '')), charset: 'utf8mb4',
      ssl: ssl || (u.searchParams.get('ssl') === 'true' ? { rejectUnauthorized: true } : undefined)
    };
  }
  return {
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'anie', password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'anie_cms', charset: 'utf8mb4', ssl
  };
}

function sourceClient() {
  if (process.env.SOURCE_TURSO_URL) {
    return { client: createClient({ url: process.env.SOURCE_TURSO_URL, authToken: process.env.SOURCE_TURSO_TOKEN }), label: 'Turso ' + process.env.SOURCE_TURSO_URL };
  }
  if (process.env.SOURCE_SQLITE_FILE) {
    const file = path.resolve(process.env.SOURCE_SQLITE_FILE);
    return { client: createClient({ url: 'file:' + file }), label: 'SQLite ' + file };
  }
  console.error('Chưa chỉ định nguồn: đặt SOURCE_TURSO_URL + SOURCE_TURSO_TOKEN, hoặc SOURCE_SQLITE_FILE.');
  process.exit(1);
}

const q = (c) => '`' + c + '`';

(async () => {
  if (!process.argv.includes('--yes')) {
    console.error('Script sẽ XOÁ dữ liệu hiện có trong các bảng cms_* của MariaDB đích rồi chép từ nguồn sang.\nChạy lại với --yes để xác nhận.');
    process.exit(1);
  }
  const { client: src, label } = sourceClient();
  const cfg = targetConfig();
  const conn = await mysql.createConnection(cfg);
  console.log(`Nguồn: ${label}\nĐích:  MariaDB ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database}`);

  const [have] = await conn.query('SHOW TABLES');
  const existing = new Set(have.map((r) => Object.values(r)[0]));
  const missing = Object.keys(TABLES).filter((t) => !existing.has(t));
  if (missing.length) {
    console.error(`MariaDB chưa có bảng: ${missing.join(', ')}.\nHãy chạy server.js một lần với cấu hình MariaDB này để tạo bảng, dừng server, rồi chạy lại script.`);
    process.exit(1);
  }

  const srcTables = new Set((await src.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => r.name));

  await conn.beginTransaction();
  try {
    for (const [table, cols] of Object.entries(TABLES)) {
      await conn.query(`DELETE FROM ${table}`);
      if (!srcTables.has(table)) { console.log(`  ${table}: không có ở nguồn, bỏ qua`); continue; }
      const rows = (await src.execute(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM ${table}`)).rows;
      const sql = `INSERT INTO ${table} (${cols.map(q).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
      let bytes = 0;
      for (const row of rows) {
        const values = cols.map((c) => {
          const v = row[c];
          if (BINARY_COLS.has(`${table}.${c}`)) { const b = Buffer.from(v); bytes += b.length; return b; }
          return v === null || v === undefined ? '' : String(v);
        });
        await conn.execute(sql, values);
      }
      console.log(`  ${table}: ${rows.length} dòng${bytes ? ` (${(bytes / 1048576).toFixed(1)} MB dữ liệu file)` : ''}`);
    }
    await conn.commit();
    console.log('Hoàn tất. Khởi động lại server.js để dùng dữ liệu mới.');
  } catch (err) {
    await conn.rollback();
    console.error('Lỗi, đã huỷ toàn bộ thay đổi trên MariaDB:', err.message);
    if (/max_allowed_packet/i.test(err.message)) console.error('Tăng max_allowed_packet của MariaDB (vd 64M) rồi chạy lại.');
    process.exitCode = 1;
  } finally {
    await conn.end();
    src.close();
  }
})().catch((err) => { console.error(err.message); process.exit(1); });
