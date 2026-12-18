/**
 * ANIE-HMI Server – Backend API for CMS data synchronization
 * 
 * All CMS data is stored in MariaDB 11.4 LTS so that:
 * - Admin changes on CMS are persisted on the server
 * - All client Showcase instances fetch the same data
 * - Any browser/machine sees the latest data
 */

const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ─────────────────────────────────────────────
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});
app.use(cors());
app.use(express.json({ limit: '10mb' })); // large for base64 images

// Behind a reverse proxy (Caddy on the server, Cloudflare in front of it): req.ip comes from X-Forwarded-For.
// The per-IP limits (rateLimit) only count real visitors once Caddy puts the visitor's own address there
// (Cloudflare's CF-Connecting-IP); otherwise req.ip is the address of a Cloudflare server.
app.set('trust proxy', 1);

// Serve ONLY the front-end files (never the whole project folder: it holds server.js, .env, ...)
const PAGE_FILES = { '/': 'index.html', '/index.html': 'index.html', '/cms': 'cms.html', '/cms.html': 'cms.html' };
const ASSET_FILES = ['app.js', 'style.css'];
for (const [route, file] of Object.entries(PAGE_FILES)) {
  app.get(route, (req, res) => {
    if (file === 'cms.html') res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY' }); // CMS never in a frame
    res.sendFile(path.join(__dirname, file));
  });
}
for (const file of ASSET_FILES) {
  app.get('/' + file, (req, res) => res.sendFile(path.join(__dirname, file)));
}

// Create uploads directory if not exists
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Uploaded files are served from this site's own address, so they must never be able to run as a page:
// no MIME sniffing, and a sandbox CSP in case one is opened directly (e.g. an old SVG logo).
const UPLOAD_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
};

// Serve uploaded files statically (legacy logos stored on disk)
app.use('/uploads', express.static(UPLOADS_DIR, { setHeaders: (res) => res.set(UPLOAD_HEADERS) }));

// ── Multer configuration for file uploads ──────────────────
// Logos are kept in memory (5MB cap) and persisted in the database (see cms_files).
// Raster images only: SVG can carry JavaScript. The browser-declared mimetype is not trusted: the real type
// is read from the file's first bytes (sniffImageType) and that is what gets stored and served.
const LOGO_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
const LOGO_TYPE_ERROR = 'Chỉ chấp nhận file ảnh PNG, JPEG, GIF hoặc WebP';
function sniffImageType(buf) {
  const ascii = (from, to) => buf.subarray(from, to).toString('latin1');
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return 'image/gif';
  if (buf.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    const okExt = /\.(png|jpe?g|gif|webp)$/i.test(file.originalname);
    if (okExt) return cb(null, true);
    cb(new Error(LOGO_TYPE_ERROR));
  }
});

// ── Video upload + FFmpeg → HLS (.m3u8) ────────────────────
const { spawn } = require('child_process');
const os = require('os');
// ffmpeg-static ships a binary (Render has no system ffmpeg); FFMPEG_PATH overrides
let FFMPEG_BIN = process.env.FFMPEG_PATH;
if (!FFMPEG_BIN) {
  try { FFMPEG_BIN = require('ffmpeg-static'); } catch (e) { /* fall back to PATH */ }
}
FFMPEG_BIN = FFMPEG_BIN || 'ffmpeg';
// Disk is ephemeral on Render: only used as scratch space, HLS output is stored in the DB
const VIDEO_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'anie-video-'));
const VIDEO_MIME = { '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t' };

let ffmpegAvailable = false;
spawn(FFMPEG_BIN, ['-version'])
  .on('error', () => console.warn('[WARN] FFmpeg not found – /api/upload-video disabled (set FFMPEG_PATH or install ffmpeg)'))
  .on('close', (code) => { ffmpegAvailable = code === 0; });

// The site is behind Cloudflare (free plan): it accepts uploads of at most 100 MB and waits at most 100 s for an
// answer. So the limit stays under 100 MB, and the conversion runs in the background (see /api/upload-video).
// app.js (MAX_VIDEO_UPLOAD_MB) uses the same limit.
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB) || 95;
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, VIDEO_TMP_DIR),
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const okExt = /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi)$/i.test(file.originalname);
    if (okExt && /^video\//.test(file.mimetype)) return cb(null, true);
    cb(new Error('Chỉ chấp nhận file video (mp4, webm, ogg, mov, m4v, mkv, avi)'));
  }
});

function convertToHLS(inputPath, outDir) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(outDir, { recursive: true });
    const args = [
      '-y', '-i', inputPath,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-vf', "scale='min(1280,iw)':-2", '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod',
      '-hls_segment_filename', path.join(outDir, 'seg_%04d.ts'),
      path.join(outDir, 'index.m3u8')
    ];
    const ff = spawn(FFMPEG_BIN, args);
    let stderr = '';
    ff.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    ff.on('error', reject);
    ff.on('close', (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg exit ${code}: ${stderr.slice(-400)}`)));
  });
}

// ── MariaDB 11.4 LTS Setup ────────────────────────────────
// Connection: DATABASE_URL=mysql://user:pass@host:3306/anie_cms
//         or DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (+ DB_SSL=true for TLS)
function mariaDbConfig() {
  const common = {
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE) || 10,
    supportBigNumbers: true,   // COUNT(*) etc. come back as JS numbers
    dateStrings: true
  };
  const ssl = /^(1|true|yes)$/i.test(process.env.DB_SSL || '') ? { rejectUnauthorized: true } : undefined;
  if (process.env.DATABASE_URL) {
    const u = new URL(process.env.DATABASE_URL);
    return {
      ...common,
      host: u.hostname,
      port: Number(u.port) || 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, '')),
      ssl: ssl || (u.searchParams.get('ssl') === 'true' ? { rejectUnauthorized: true } : undefined)
    };
  }
  return {
    ...common,
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'anie',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'anie_cms',
    ssl
  };
}

const dbConfig = mariaDbConfig();
const pool = mysql.createPool(dbConfig);
const DB_LABEL = `MariaDB ${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`;

// Runs one statement and returns { rows, rowsAffected } (the shape the routes below use).
// Statements with parameters use the binary protocol so BLOBs are not hex-encoded.
async function runSql(sql, args = []) {
  const [result] = args.length ? await pool.execute(sql, args) : await pool.query(sql);
  return Array.isArray(result)
    ? { rows: result, rowsAffected: result.length }
    : { rows: [], rowsAffected: result.affectedRows };
}

// CMS data lives in JSON blobs: each CMS "table" is one row (table_name → JSON).
// `key` and `schema` are reserved words in MariaDB, so they are always back-quoted.
const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS cms_data (
     table_name VARCHAR(191) NOT NULL PRIMARY KEY,
     data       LONGTEXT     NOT NULL DEFAULT '[]'
   ) ${TABLE_OPTIONS}`,
  `CREATE TABLE IF NOT EXISTS cms_schemas (
     table_name VARCHAR(191) NOT NULL PRIMARY KEY,
     \`schema\`   LONGTEXT     NOT NULL DEFAULT '[]'
   ) ${TABLE_OPTIONS}`,
  // Small uploaded files (logos)
  `CREATE TABLE IF NOT EXISTS cms_files (
     file_name    VARCHAR(191) NOT NULL PRIMARY KEY,
     content_type VARCHAR(191) NOT NULL,
     data         LONGBLOB     NOT NULL
   ) ${TABLE_OPTIONS}`,
  // HLS playlists + segments
  `CREATE TABLE IF NOT EXISTS cms_videos (
     video_id     VARCHAR(64)  NOT NULL,
     file_name    VARCHAR(191) NOT NULL,
     content_type VARCHAR(191) NOT NULL,
     data         LONGBLOB     NOT NULL,
     PRIMARY KEY (video_id, file_name)
   ) ${TABLE_OPTIONS}`,
  // Public settings (returned by GET /api/data)
  `CREATE TABLE IF NOT EXISTS cms_settings (
     \`key\`   VARCHAR(191) NOT NULL PRIMARY KEY,
     value   LONGTEXT     NOT NULL DEFAULT ''
   ) ${TABLE_OPTIONS}`,
  // Member accounts. Roles: admin | member.  Status: pending | approved | rejected.
  `CREATE TABLE IF NOT EXISTS cms_users (
     id            VARCHAR(64)  NOT NULL PRIMARY KEY,
     email         VARCHAR(191) NOT NULL UNIQUE,
     name          VARCHAR(255) NOT NULL,
     password_hash VARCHAR(255) NOT NULL,
     role          VARCHAR(20)  NOT NULL DEFAULT 'member',
     status        VARCHAR(20)  NOT NULL DEFAULT 'pending',
     created_at    VARCHAR(40)  NOT NULL
   ) ${TABLE_OPTIONS}`,
  // Kept out of cms_settings because GET /api/data returns every setting publicly
  `CREATE TABLE IF NOT EXISTS cms_secrets (
     \`key\`   VARCHAR(191) NOT NULL PRIMARY KEY,
     value   TEXT         NOT NULL
   ) ${TABLE_OPTIONS}`,
  // Requests sent by visitors through the public collaboration form. Private: only admins read them
  // (GET /api/admin/partner-requests); they are never part of GET /api/data.
  `CREATE TABLE IF NOT EXISTS cms_partner_requests (
     id          VARCHAR(64)  NOT NULL PRIMARY KEY,
     name        VARCHAR(191) NOT NULL,
     spec        VARCHAR(191) NOT NULL DEFAULT '',
     contact     VARCHAR(255) NOT NULL,
     notes       TEXT         NOT NULL,
     created_at  VARCHAR(40)  NOT NULL
   ) ${TABLE_OPTIONS}`,
  // Revision of each CMS table: a new random value on every write (see saveTables)
  "ALTER TABLE cms_data ADD COLUMN IF NOT EXISTS rev VARCHAR(32) NOT NULL DEFAULT ''",
  // Upload time of each video file, so a video that was just uploaded is never cleaned up as unused
  'ALTER TABLE cms_videos ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'
];

const schemaReady = (async () => {
  for (const sql of SCHEMA_SQL) await runSql(sql);
  const [[ver]] = await pool.query('SELECT VERSION() AS v');
  console.log(`[INFO] Connected to ${DB_LABEL} (server ${ver.v})`);
})();
schemaReady.catch((err) => {
  console.error(`[FATAL] Cannot initialise ${DB_LABEL}: ${err.message}`);
  process.exit(1);
});

// Every query waits until the tables exist. Accepts db.execute(sql, args) or db.execute({ sql, args }).
const db = {
  async execute(query, args) {
    const sql = typeof query === 'string' ? query : query.sql;
    const params = (typeof query === 'string' ? args : query.args) || [];
    await schemaReady;
    return runSql(sql, params);
  }
};

// ── Member accounts (register → admin approval → login) ───
// Roles: admin | member.  Status: pending | approved | rejected.
// The first admin comes from CMS_ADMIN_EMAIL + CMS_ADMIN_PASSWORD (environment variables).
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const authReady = (async () => {
  await schemaReady;
  const adminEmail = (process.env.CMS_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.CMS_ADMIN_PASSWORD || '';
  if (adminEmail && adminPassword.length >= 8) {
    const hash = await hashPassword(adminPassword);
    const existing = await db.execute({ sql: 'SELECT id FROM cms_users WHERE email = ?', args: [adminEmail] });
    if (existing.rows.length) {
      await db.execute({
        sql: "UPDATE cms_users SET password_hash = ?, role = 'admin', status = 'approved' WHERE email = ?",
        args: [hash, adminEmail]
      });
    } else {
      await db.execute({
        sql: "INSERT INTO cms_users (id, email, name, password_hash, role, status, created_at) VALUES (?, ?, 'Quản trị viên', ?, 'admin', 'approved', ?)",
        args: [uuidv4(), adminEmail, hash, new Date().toISOString()]
      });
    }
    console.log(`[INFO] CMS admin account ready: ${adminEmail}`);
  } else {
    const admins = await db.execute("SELECT COUNT(*) AS cnt FROM cms_users WHERE role = 'admin' AND status = 'approved'");
    if (admins.rows[0].cnt === 0) {
      console.warn('[WARN] No CMS admin exists. Set CMS_ADMIN_EMAIL and CMS_ADMIN_PASSWORD (min 8 chars) to create one.');
    }
  }
})().catch((err) => console.error('[ERROR] auth setup failed:', err));

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [saltHex, keyHex] = String(stored || '').split(':');
  if (!saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

let secretPromise;
function getAuthSecret() {
  if (process.env.CMS_SECRET) return Promise.resolve(process.env.CMS_SECRET);
  if (!secretPromise) {
    secretPromise = (async () => {
      await authReady;
      const r = await db.execute("SELECT value FROM cms_secrets WHERE `key` = 'token_secret'");
      if (r.rows.length) return r.rows[0].value;
      const secret = crypto.randomBytes(32).toString('hex');
      await db.execute({ sql: "INSERT IGNORE INTO cms_secrets (`key`, value) VALUES ('token_secret', ?)", args: [secret] });
      const again = await db.execute("SELECT value FROM cms_secrets WHERE `key` = 'token_secret'");
      return again.rows[0].value;
    })();
  }
  return secretPromise;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function signToken(userId) {
  const payload = b64url(JSON.stringify({ u: userId, e: Date.now() + TOKEN_TTL_MS }));
  const sig = crypto.createHmac('sha256', await getAuthSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** Returns the approved user behind the Bearer token, or null. Re-checks the DB so revocation is immediate. */
async function authenticate(req) {
  const m = (req.headers.authorization || '').match(/^Bearer ([\w-]+\.[\w-]+)$/);
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  const expected = crypto.createHmac('sha256', await getAuthSecret()).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!data || typeof data.u !== 'string' || !(data.e > Date.now())) return null;
  await authReady;
  const r = await db.execute({ sql: 'SELECT id, email, name, role, status FROM cms_users WHERE id = ?', args: [data.u] });
  const user = r.rows[0];
  return user && user.status === 'approved' ? { id: user.id, email: user.email, name: user.name, role: user.role } : null;
}

function requireMember(req, res, next) {
  authenticate(req).then((user) => {
    if (!user) return res.status(401).json({ success: false, error: 'Cần đăng nhập bằng tài khoản đã được duyệt' });
    req.user = user;
    next();
  }).catch((err) => { console.error('[ERROR] auth:', err.message); res.status(500).json({ success: false, error: 'Lỗi xác thực' }); });
}

function requireAdmin(req, res, next) {
  requireMember(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Chỉ quản trị viên được phép' });
    next();
  });
}

/** Tiny in-memory per-IP limiter for the public endpoints. */
function rateLimit(name, max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = `${name}:${req.ip}`;
    const entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + windowMs });
    else if (++entry.count > max) return res.status(429).json({ success: false, error: 'Quá nhiều yêu cầu, vui lòng thử lại sau' });
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    next();
  };
}

app.post('/api/auth/register', rateLimit('register', 5, 60 * 60 * 1000), async (req, res) => {
  try {
    await authReady;
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2 || name.length > 80) return res.status(400).json({ success: false, error: 'Họ tên phải từ 2 đến 80 ký tự' });
    if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ success: false, error: 'Email không hợp lệ' });
    if (password.length < 8 || password.length > 100) return res.status(400).json({ success: false, error: 'Mật khẩu phải từ 8 đến 100 ký tự' });
    const exists = await db.execute({ sql: 'SELECT id FROM cms_users WHERE email = ?', args: [email] });
    if (exists.rows.length) return res.status(409).json({ success: false, error: 'Email này đã được đăng ký' });
    await db.execute({
      sql: "INSERT INTO cms_users (id, email, name, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'member', 'pending', ?)",
      args: [uuidv4(), email, name, await hashPassword(password), new Date().toISOString()]
    });
    res.json({ success: true, message: 'Đã gửi đăng ký. Tài khoản cần được quản trị viên duyệt trước khi đăng nhập.' });
  } catch (err) {
    console.error('[ERROR] POST /api/auth/register:', err.message);
    res.status(500).json({ success: false, error: 'Không đăng ký được' });
  }
});

const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
app.post('/api/auth/login', rateLimit('login', 20, 15 * 60 * 1000), async (req, res) => {
  try {
    await authReady;
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const r = await db.execute({ sql: 'SELECT * FROM cms_users WHERE email = ?', args: [email] });
    const user = r.rows[0];
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ success: false, error: 'Email hoặc mật khẩu không đúng' });
    if (user.status === 'pending') {
      return res.status(403).json({ success: false, status: 'pending', error: 'Tài khoản đang chờ quản trị viên duyệt.' });
    }
    if (user.status !== 'approved') {
      return res.status(403).json({ success: false, status: user.status, error: 'Tài khoản không được phép truy cập. Vui lòng liên hệ quản trị viên.' });
    }
    res.json({
      success: true,
      token: await signToken(user.id),
      user: { id: user.id, email: user.email, name: user.name, role: user.role }
    });
  } catch (err) {
    console.error('[ERROR] POST /api/auth/login:', err.message);
    res.status(500).json({ success: false, error: 'Không đăng nhập được' });
  }
});

app.get('/api/auth/me', requireMember, (req, res) => res.json({ success: true, user: req.user }));

app.get('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    const r = await db.execute('SELECT id, email, name, role, status, created_at FROM cms_users ORDER BY created_at DESC');
    res.json({ success: true, users: r.rows.map((u) => ({ ...u })) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (id === req.user.id) return res.status(400).json({ success: false, error: 'Không thể tự thay đổi tài khoản của mình' });
    const { status, role } = req.body || {};
    if (status !== undefined && !['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Trạng thái không hợp lệ' });
    }
    if (role !== undefined && !['admin', 'member'].includes(role)) {
      return res.status(400).json({ success: false, error: 'Vai trò không hợp lệ' });
    }
    if (status === undefined && role === undefined) return res.status(400).json({ success: false, error: 'Không có thay đổi' });
    const target = await db.execute({ sql: 'SELECT status FROM cms_users WHERE id = ?', args: [id] });
    if (!target.rows.length) return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản' });
    if (role === 'admin' && (status ?? target.rows[0].status) !== 'approved') {
      return res.status(400).json({ success: false, error: 'Chỉ có thể đặt quyền quản trị cho tài khoản đã duyệt' });
    }
    if (status !== undefined) await db.execute({ sql: 'UPDATE cms_users SET status = ? WHERE id = ?', args: [status, id] });
    if (role !== undefined) await db.execute({ sql: 'UPDATE cms_users SET role = ? WHERE id = ?', args: [role, id] });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    if (req.params.id === req.user.id) return res.status(400).json({ success: false, error: 'Không thể xóa chính mình' });
    await db.execute({ sql: 'DELETE FROM cms_users WHERE id = ?', args: [req.params.id] });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * Public contact/partnership form. The request is stored privately (cms_partner_requests) for the admins to
 * review in /cms: it is NOT published on the site and the visitor's contact details stay private.
 */
const MAX_PARTNER_REQUESTS = 500; // stops a spammer from filling the database; admins delete handled requests
app.post('/api/partner-request', rateLimit('partner', 5, 60 * 60 * 1000), async (req, res) => {
  try {
    const body = req.body || {};
    const clip = (v, n) => String(v || '').trim().slice(0, n);
    const name = clip(body.name, 150);
    const contact = clip(body.contact, 200);
    if (!name || !contact) return res.status(400).json({ success: false, error: 'Vui lòng nhập tên đơn vị và thông tin liên hệ' });
    const count = await db.execute('SELECT COUNT(*) AS cnt FROM cms_partner_requests');
    if (count.rows[0].cnt >= MAX_PARTNER_REQUESTS) {
      console.warn('[WARN] POST /api/partner-request: inbox full, request refused');
      return res.status(503).json({ success: false, error: 'Hiện chưa nhận thêm yêu cầu, vui lòng liên hệ qua email' });
    }
    await db.execute({
      sql: 'INSERT INTO cms_partner_requests (id, name, spec, contact, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [uuidv4(), name, clip(body.spec, 150), contact, clip(body.notes, 2000), new Date().toISOString()]
    });
    res.json({ success: true });
  } catch (err) {
    console.error('[ERROR] POST /api/partner-request:', err.message);
    res.status(500).json({ success: false, error: 'Không gửi được yêu cầu' });
  }
});

app.get('/api/admin/partner-requests', requireAdmin, async (req, res) => {
  try {
    const r = await db.execute('SELECT id, name, spec, contact, notes, created_at FROM cms_partner_requests ORDER BY created_at DESC');
    res.json({ success: true, requests: r.rows.map((x) => ({ ...x })) });
  } catch (err) {
    console.error('[ERROR] GET /api/admin/partner-requests:', err.message);
    res.status(500).json({ success: false, error: 'Không tải được danh sách yêu cầu' });
  }
});

app.delete('/api/admin/partner-requests/:id', requireAdmin, async (req, res) => {
  try {
    await db.execute({ sql: 'DELETE FROM cms_partner_requests WHERE id = ?', args: [req.params.id] });
    res.json({ success: true });
  } catch (err) {
    console.error('[ERROR] DELETE /api/admin/partner-requests:', err.message);
    res.status(500).json({ success: false, error: 'Không xóa được yêu cầu' });
  }
});

// ── Saving CMS tables (protects against two editors overwriting each other) ──
const newRev = () => crypto.randomBytes(8).toString('hex');

/**
 * Writes CMS tables ({ tableName: rows }) in one transaction and returns { conflicts, revs }.
 * `revs` ({ tableName: rev }) are the revisions the editor based its changes on (from GET /api/data or its
 * previous save). If a table was changed by someone else since then, NOTHING is written and its name is
 * returned in `conflicts`: a stale editor can no longer wipe out another person's work.
 * Tables whose content is unchanged are not rewritten. `revs` === null (older app.js): overwrite as before.
 */
async function saveTables(tables, revs) {
  await schemaReady;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const conflicts = [];
    const result = {};
    for (const [name, rows] of Object.entries(tables)) {
      const json = JSON.stringify(rows);
      const [found] = await conn.execute('SELECT data, rev FROM cms_data WHERE table_name = ? FOR UPDATE', [name]);
      const current = found[0];
      if (current && current.data === json) { result[name] = current.rev; continue; } // nothing to write
      if (revs && (revs[name] ?? null) !== (current ? current.rev : null)) { conflicts.push(name); continue; }
      result[name] = newRev();
      await conn.execute(
        'INSERT INTO cms_data (table_name, data, rev) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), rev = VALUES(rev)',
        [name, json, result[name]]
      );
    }
    if (conflicts.length) {
      await conn.rollback();
      return { conflicts, revs: {} };
    }
    await conn.commit();
    return { conflicts, revs: result };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

const conflictError = (tables) =>
  `Bảng ${tables.join(', ')} vừa được người khác sửa. Hãy tải lại dữ liệu mới nhất rồi làm lại thay đổi của bạn.`;

// ── Seed Data ─────────────────────────────────────────────
// The initial seed data (same as INITIAL_SEED_DB from the HTML).
// We only seed if the database is empty.
const TABLES = [
  'people',
  'research_domains',
  'projects_tasks',
  'products',
  'publications',
  'resources_networking'
];

async function isFreshDatabase() {
  const result = await db.execute('SELECT COUNT(*) as cnt FROM cms_data');
  return result.rows[0].cnt === 0;
}

async function seedDatabase() {
  const seedPath = path.join(__dirname, 'seed-data.json');
  if (!fs.existsSync(seedPath)) {
    console.warn('[WARN] seed-data.json not found – skipping seed');
    return;
  }
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf-8'));

  for (const tbl of TABLES) {
    if (seed.data && seed.data[tbl]) {
      await db.execute(
        'REPLACE INTO cms_data (table_name, data, rev) VALUES (?, ?, ?)',
        [tbl, JSON.stringify(seed.data[tbl]), newRev()]
      );
    }
    if (seed.schemas && seed.schemas[tbl]) {
      await db.execute(
        'REPLACE INTO cms_schemas (table_name, `schema`) VALUES (?, ?)',
        [tbl, JSON.stringify(seed.schemas[tbl])]
      );
    }
  }
  console.log('[INFO] Database seeded with initial data');
}

(async () => {
  if (await isFreshDatabase()) {
    await seedDatabase();
  }
})();

// ── API Routes ────────────────────────────────────────────

/**
 * GET /api/data
 * Returns ALL tables' data + schemas + settings in one request.
 * This is what the Showcase client calls on load.
 */
app.get('/api/data', async (req, res) => {
  try {
    const dataResult = await db.execute('SELECT table_name, data, rev FROM cms_data');
    const schemaResult = await db.execute('SELECT table_name, `schema` FROM cms_schemas');
    const settingsResult = await db.execute('SELECT `key`, value FROM cms_settings');

    const data = {};
    const revs = {}; // send back with PUT /api/data (see saveTables)
    for (const row of dataResult.rows) {
      data[row.table_name] = JSON.parse(row.data);
      revs[row.table_name] = row.rev;
    }

    const schemas = {};
    for (const row of schemaResult.rows) {
      schemas[row.table_name] = JSON.parse(row.schema);
    }
    
    const settings = {};
    for (const row of settingsResult.rows) {
      settings[row.key] = row.value;
    }

    res.json({ success: true, data, revs, schemas, settings });
  } catch (err) {
    console.error('[ERROR] GET /api/data:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/data/:tableName
 * Returns data for a single table.
 */
app.get('/api/data/:tableName', async (req, res) => {
  try {
    const { tableName } = req.params;
    const result = await db.execute('SELECT data, rev FROM cms_data WHERE table_name = ?', [tableName]);
    if (result.rows.length === 0) {
      return res.json({ success: true, data: [], rev: null });
    }
    res.json({ success: true, data: JSON.parse(result.rows[0].data), rev: result.rows[0].rev });
  } catch (err) {
    console.error(`[ERROR] GET /api/data/${req.params.tableName}:`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/data/:tableName   body: { data: [...], rev }
 * Replaces the entire data array for a table. `rev` = the revision the change is based on (GET /api/data/:tableName);
 * 409 if the table was changed by someone else since then.
 */
app.put('/api/data/:tableName', requireMember, async (req, res) => {
  try {
    const { tableName } = req.params;
    const { data, rev } = req.body || {};
    if (!Array.isArray(data)) {
      return res.status(400).json({ success: false, error: 'data must be an array' });
    }
    const saved = await saveTables({ [tableName]: data }, rev === undefined ? null : { [tableName]: rev });
    if (saved.conflicts.length) return res.status(409).json({ success: false, error: conflictError(saved.conflicts), conflicts: saved.conflicts });
    res.json({ success: true, rev: saved.revs[tableName] });
  } catch (err) {
    console.error(`[ERROR] PUT /api/data/${req.params.tableName}:`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/data  (bulk)   body: { data: { table: [...] }, revs: { table: rev } }
 * Saves the tables sent (the CMS sends only the ones it changed), all or nothing.
 * `revs` = the revisions the changes are based on; 409 + `conflicts` if someone else changed one of them meanwhile.
 * Returns the new `revs`.
 */
app.put('/api/data', requireMember, async (req, res) => {
  try {
    const { data, revs } = req.body || {};
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.values(data).every(Array.isArray)) {
      return res.status(400).json({ success: false, error: 'data must be an object of arrays' });
    }
    const saved = await saveTables(data, revs && typeof revs === 'object' ? revs : null);
    if (saved.conflicts.length) return res.status(409).json({ success: false, error: conflictError(saved.conflicts), conflicts: saved.conflicts });
    res.json({ success: true, revs: saved.revs });
  } catch (err) {
    console.error('[ERROR] PUT /api/data (bulk):', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/schemas
 * Returns all table schemas.
 */
app.get('/api/schemas', async (req, res) => {
  try {
    const result = await db.execute('SELECT table_name, `schema` FROM cms_schemas');
    const schemas = {};
    for (const row of result.rows) {
      schemas[row.table_name] = JSON.parse(row.schema);
    }
    res.json({ success: true, schemas });
  } catch (err) {
    console.error('[ERROR] GET /api/schemas:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/schemas
 * Replaces all schemas. Called by CMS after schema changes.
 */
app.put('/api/schemas', requireMember, async (req, res) => {
  try {
    const { schemas } = req.body;
    if (!schemas || typeof schemas !== 'object') {
      return res.status(400).json({ success: false, error: 'schemas must be an object' });
    }
    for (const [tbl, cols] of Object.entries(schemas)) {
      await db.execute(
        'REPLACE INTO cms_schemas (table_name, `schema`) VALUES (?, ?)',
        [tbl, JSON.stringify(cols)]
      );
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[ERROR] PUT /api/schemas:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/reset
 * Resets the database to initial seed data.
 */
app.post('/api/reset', requireAdmin, async (req, res) => {
  try {
    await db.execute('DELETE FROM cms_data');
    await db.execute('DELETE FROM cms_schemas');
    await seedDatabase();
    res.json({ success: true, message: 'Database reset to seed data' });
  } catch (err) {
    console.error('[ERROR] POST /api/reset:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/settings/:key
 */
app.get('/api/settings/:key', async (req, res) => {
  try {
    const result = await db.execute('SELECT value FROM cms_settings WHERE `key` = ?', [req.params.key]);
    res.json({ success: true, value: result.rows.length > 0 ? result.rows[0].value : null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/settings/:key
 */
app.put('/api/settings/:key', requireMember, async (req, res) => {
  try {
    const { value } = req.body;
    await db.execute(
      'REPLACE INTO cms_settings (`key`, value) VALUES (?, ?)',
      [req.params.key, value || '']
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/** Deletes the file behind a logo setting (DB row, or legacy file on disk). */
async function removeStoredLogo(settingKey) {
  const result = await db.execute({ sql: 'SELECT value FROM cms_settings WHERE `key` = ?', args: [settingKey] });
  const currentUrl = result.rows.length > 0 ? String(result.rows[0].value || '') : '';
  const filename = path.basename(currentUrl);
  if (currentUrl.startsWith('/uploads/logos/')) {
    await db.execute({ sql: 'DELETE FROM cms_files WHERE file_name = ?', args: [filename] });
  } else if (currentUrl.startsWith('/uploads/logo-')) { // legacy: stored on disk
    fs.rm(path.join(UPLOADS_DIR, filename), { force: true }, () => {});
  }
}

/**
 * GET /uploads/logos/:file – serves logo images from the database
 */
app.get('/uploads/logos/:file', async (req, res) => {
  try {
    const { file } = req.params;
    if (!/^[\w-]+\.\w+$/.test(file)) return res.sendStatus(404);
    const r = await db.execute({ sql: 'SELECT content_type, data FROM cms_files WHERE file_name = ?', args: [file] });
    if (r.rows.length === 0) return res.sendStatus(404);
    res.set({ ...UPLOAD_HEADERS, 'Content-Type': r.rows[0].content_type, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.send(Buffer.from(r.rows[0].data));
  } catch (err) {
    console.error('[ERROR] GET /uploads/logos:', err.message);
    res.sendStatus(500);
  }
});

/**
 * POST /api/upload-logo
 * Uploads a logo file to the server and returns its URL
 */
function receiveLogo(req, res, next) {
  upload.single('logo')(req, res, (err) => {
    if (!err) return next();
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ success: false, error: tooBig ? 'Ảnh logo tối đa 5 MB' : LOGO_TYPE_ERROR });
  });
}

app.post('/api/upload-logo', requireMember, receiveLogo, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Không có file ảnh được tải lên' });
    }
    const contentType = sniffImageType(req.file.buffer);
    if (!contentType) return res.status(400).json({ success: false, error: LOGO_TYPE_ERROR });

    // Get slot from request body (1 or 2)
    const slot = req.body.slot || '1';

    // Persist the image in the database and build its public URL
    const filename = `logo-${uuidv4()}${LOGO_TYPES[contentType]}`;
    await db.execute({
      sql: 'REPLACE INTO cms_files (file_name, content_type, data) VALUES (?, ?, ?)',
      args: [filename, contentType, req.file.buffer]
    });
    req.file.filename = filename;
    const logoUrl = `/uploads/logos/${filename}`;

    // Save the logo URL to settings based on slot (and drop the slot's previous logo file)
    const settingKey = slot === '1' ? 'logo1_url' : 'logo2_url';
    await removeStoredLogo(settingKey);
    await db.execute(
      'REPLACE INTO cms_settings (`key`, value) VALUES (?, ?)',
      [settingKey, logoUrl]
    );
    
    // Return success response with the logo URL
    res.json({ 
      success: true, 
      url: logoUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      slot: slot
    });
  } catch (err) {
    console.error('[ERROR] POST /api/upload-logo:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * Video conversions run in the background, one at a time (FFmpeg uses every CPU core): the upload request
 * answers at once and the browser asks GET /api/upload-video/:id until the video is ready.
 * Jobs are kept in memory for an hour after they finish; a restart forgets unfinished ones.
 */
const videoJobs = new Map(); // id → { status: 'queued' | 'processing' | 'done' | 'error', error }
let videoQueue = Promise.resolve();

async function convertAndStoreVideo(id, tmpPath) {
  const job = videoJobs.get(id);
  job.status = 'processing';
  const outDir = path.join(VIDEO_TMP_DIR, id);
  try {
    await convertToHLS(tmpPath, outDir);
    // Store segments first, playlist last, so a partial upload is never playable
    const files = fs.readdirSync(outDir).sort((a, b) => (a.endsWith('.m3u8') ? 1 : 0) - (b.endsWith('.m3u8') ? 1 : 0));
    for (const name of files) {
      await db.execute({
        sql: 'REPLACE INTO cms_videos (video_id, file_name, content_type, data) VALUES (?, ?, ?, ?)',
        args: [id, name, VIDEO_MIME[path.extname(name)] || 'application/octet-stream', fs.readFileSync(path.join(outDir, name))]
      });
    }
    job.status = 'done';
  } catch (err) {
    console.error('[ERROR] video conversion:', err.message);
    await db.execute({ sql: 'DELETE FROM cms_videos WHERE video_id = ?', args: [id] }).catch(() => {});
    job.status = 'error';
    job.error = 'Chuyển đổi HLS thất bại (file hỏng hoặc định dạng không hỗ trợ)';
  } finally {
    fs.rm(tmpPath, { force: true }, () => {});
    fs.rm(outDir, { recursive: true, force: true }, () => {});
    setTimeout(() => videoJobs.delete(id), 60 * 60 * 1000).unref();
  }
}

/**
 * POST /api/upload-video
 * Receives a video file and queues its conversion to HLS. Answers 202 { jobId } at once:
 * poll GET /api/upload-video/:jobId for { status, url }.
 */
app.post('/api/upload-video', requireMember, (req, res) => {
  videoUpload.single('video')(req, res, (uploadErr) => {
    if (uploadErr) {
      const tooBig = uploadErr.code === 'LIMIT_FILE_SIZE';
      return res.status(tooBig ? 413 : 400).json({ success: false, error: tooBig ? `Video tối đa ${MAX_VIDEO_MB} MB` : uploadErr.message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Không có file video được tải lên' });
    }
    const tmpPath = req.file.path;
    if (!ffmpegAvailable) {
      fs.rm(tmpPath, { force: true }, () => {});
      return res.status(503).json({ success: false, error: 'Server chưa cài FFmpeg' });
    }
    const id = uuidv4();
    videoJobs.set(id, { status: 'queued' });
    videoQueue = videoQueue.then(() => convertAndStoreVideo(id, tmpPath));
    res.status(202).json({
      success: true,
      jobId: id,
      statusUrl: `/api/upload-video/${id}`,
      originalName: req.file.originalname,
      size: req.file.size
    });
  });
});

app.get('/api/upload-video/:id', requireMember, (req, res) => {
  const job = videoJobs.get(req.params.id);
  if (!job) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy video đang chuyển đổi (server có thể vừa khởi động lại), vui lòng tải lên lại' });
  }
  res.json({
    success: true,
    status: job.status,
    url: job.status === 'done' ? `/uploads/videos/${req.params.id}/index.m3u8` : undefined,
    error: job.error
  });
});

/**
 * Videos no record, setting or schema refers to any more (replaced or deleted in the CMS), uploaded more than
 * a day ago (a video uploaded just now may belong to a record that is still being edited).
 */
async function findUnusedVideos() {
  const texts = [
    ...(await db.execute('SELECT data AS t FROM cms_data')).rows,
    ...(await db.execute('SELECT value AS t FROM cms_settings')).rows,
    ...(await db.execute('SELECT `schema` AS t FROM cms_schemas')).rows
  ].map((row) => row.t).join('\n');
  const used = new Set([...texts.matchAll(/\/uploads\/videos\/([\w-]+)\//g)].map((m) => m[1]));
  const r = await db.execute(
    'SELECT video_id, SUM(LENGTH(data)) AS bytes, MAX(created_at) AS uploaded FROM cms_videos ' +
    'GROUP BY video_id HAVING MAX(created_at) < NOW() - INTERVAL 1 DAY'
  );
  return r.rows
    .filter((v) => !used.has(v.video_id) && !['queued', 'processing'].includes((videoJobs.get(v.video_id) || {}).status))
    .map((v) => ({ id: v.video_id, bytes: Number(v.bytes), uploaded: v.uploaded }));
}

app.get('/api/admin/videos/unused', requireAdmin, async (req, res) => {
  try {
    const videos = await findUnusedVideos();
    res.json({ success: true, videos, totalBytes: videos.reduce((n, v) => n + v.bytes, 0) });
  } catch (err) {
    console.error('[ERROR] GET /api/admin/videos/unused:', err.message);
    res.status(500).json({ success: false, error: 'Không kiểm tra được video' });
  }
});

app.delete('/api/admin/videos/unused', requireAdmin, async (req, res) => {
  try {
    const videos = await findUnusedVideos(); // checked again at delete time
    for (const v of videos) await db.execute({ sql: 'DELETE FROM cms_videos WHERE video_id = ?', args: [v.id] });
    console.log(`[INFO] ${req.user.email} deleted ${videos.length} unused video(s)`);
    res.json({ success: true, deleted: videos.length, totalBytes: videos.reduce((n, v) => n + v.bytes, 0) });
  } catch (err) {
    console.error('[ERROR] DELETE /api/admin/videos/unused:', err.message);
    res.status(500).json({ success: false, error: 'Không xóa được video' });
  }
});

/**
 * GET /uploads/videos/:id/:file  – serves HLS playlist/segments from the database
 */
app.get('/uploads/videos/:id/:file', async (req, res) => {
  try {
    const { id, file } = req.params;
    if (!/^[\w-]+$/.test(id) || !/^[\w.-]+\.(m3u8|ts)$/.test(file)) return res.sendStatus(404);
    const r = await db.execute({ sql: 'SELECT content_type, data FROM cms_videos WHERE video_id = ? AND file_name = ?', args: [id, file] });
    if (r.rows.length === 0) return res.sendStatus(404);
    res.set({
      'Content-Type': r.rows[0].content_type,
      'Cache-Control': 'public, max-age=31536000, immutable'
    });
    res.send(Buffer.from(r.rows[0].data));
  } catch (err) {
    console.error('[ERROR] GET /uploads/videos:', err.message);
    res.sendStatus(500);
  }
});

/**
 * DELETE /api/logo/:slot
 * Deletes a specific logo from the server and database
 */
app.delete('/api/logo/:slot', requireMember, async (req, res) => {
  try {
    const { slot } = req.params;
    const settingKey = slot === '1' ? 'logo1_url' : 'logo2_url';
    
    await removeStoredLogo(settingKey);
    await db.execute('DELETE FROM cms_settings WHERE `key` = ?', [settingKey]);

    res.json({ success: true, message: `Logo ${slot} đã được xóa` });
  } catch (err) {
    console.error('[ERROR] DELETE /api/logo/:slot:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/logo
 * Returns all logo URLs
 */
app.get('/api/logo', async (req, res) => {
  try {
    const result = await db.execute('SELECT `key`, value FROM cms_settings WHERE `key` IN (?, ?)', ['logo1_url', 'logo2_url']);
    const logos = { logo1_url: null, logo2_url: null };
    
    for (const row of result.rows) {
      logos[row.key] = row.value;
    }
    
    res.json({ success: true, logos });
  } catch (err) {
    console.error('[ERROR] GET /api/logo:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── Fallback: unknown API → JSON 404, anything else → public site ───
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, error: 'Not found' });
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Start Server ──────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🟢  ANIE-HMI Server running at http://localhost:${PORT}`);
  console.log(`    📄  Showcase:  http://localhost:${PORT}/`);
  console.log(`    🔐  ANIE CMS:  http://localhost:${PORT}/cms`);
  console.log(`    🔗  API:       http://localhost:${PORT}/api/data`);
  console.log(`    💾  Database:  ${DB_LABEL}\n`);
});