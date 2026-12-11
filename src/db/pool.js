const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;

const pool = connectionString
  ? new Pool({
      connectionString,
      ssl: process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: false }
        : false
    })
  : null;

async function query(text, params = []) {
  if (!pool) {
    throw new Error('DATABASE_URL غير مضبوط. يرجى إعداد قاعدة البيانات أولاً.');
  }
  return pool.query(text, params);
}

async function initDatabase() {
  if (!pool) {
    console.warn('[DB] DATABASE_URL غير مضبوط؛ لن يتم الاتصال بقاعدة البيانات حتى إضافتها.');
    return false;
  }

  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(120) NOT NULL,
      email VARCHAR(160) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(30) NOT NULL DEFAULT 'staff',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS quick_entries (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      file_code VARCHAR(100) NOT NULL,
      entry_type VARCHAR(80) NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      amount NUMERIC(14, 2),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS office_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      form_url TEXT NOT NULL DEFAULT '',
      sheet_url TEXT NOT NULL DEFAULT 'https://docs.google.com/spreadsheets/d/1E6Yg6H4c4pst_Vbwsoc1ilmDIZI1lWBSGh5aFVU06UM/edit',
      docs_url TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS office_structure (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      badge VARCHAR(40) NOT NULL
    );
  `);

  const defaults = [
    [1, '1. لوحة التحكم والمتابعة التنفيذية', 'KPIs'],
    [2, '2. سجل الموكلين والوكالات', 'CL-001'],
    [3, '3. سجل القضايا والملفات المفتوحة', 'القضايا'],
    [4, '4. الجلسات والمواعيد الحتمية والطعون', 'المواعيد'],
    [5, '5. الحسابات والأتعاب والمصروفات', 'المالية'],
    [6, '6. ردود النموذج 1 (الواردة من الجوال)', 'تلقائي']
  ];

  for (const [id, title, badge] of defaults) {
    await query(
      `INSERT INTO office_structure (id, title, badge)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [id, title, badge]
    );
  }

  return true;
}

module.exports = {
  pool,
  query,
  initDatabase
};
