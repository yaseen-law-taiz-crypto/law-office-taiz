const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
const { signToken, setAuthCookie, clearAuthCookie, requireAuth } = require('../middleware/auth');

const router = express.Router();

const DEFAULT_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1E6Yg6H4c4pst_Vbwsoc1ilmDIZI1lWBSGh5aFVU06UM/edit';

function isValidHttpUrl(val) {
  if (!val) return true;
  try {
    const u = new URL(val);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

router.post('/register', async (req, res) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!fullName || fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ error: 'يرجى إدخال الاسم الكامل بشكل صحيح.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' });
    }

    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل مسبقاً.' });
    }

    const countResult = await query('SELECT COUNT(*)::int AS total FROM users');
    const role = countResult.rows[0].total === 0 ? 'admin' : 'staff';

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await query(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, full_name, email, role, created_at`,
      [fullName, email, passwordHash, role]
    );

    const user = created.rows[0];
    await query(
      `INSERT INTO office_settings (user_id, form_url, sheet_url, docs_url)
       VALUES ($1, '', $2, '')
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id, DEFAULT_SHEET_URL]
    );

    const token = signToken({ id: user.id, email: user.email, role: user.role, full_name: user.full_name });
    setAuthCookie(res, token);

    return res.status(201).json({ user });
  } catch (err) {
    console.error('[AUTH REGISTER ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر إتمام إنشاء الحساب حالياً.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
    }

    const result = await query(
      'SELECT id, full_name, email, password_hash, role, created_at FROM users WHERE email = $1',
      [email]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    const user = result.rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    await query(
      `INSERT INTO office_settings (user_id, form_url, sheet_url, docs_url)
       VALUES ($1, '', $2, '')
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id, DEFAULT_SHEET_URL]
    );

    const token = signToken({ id: user.id, email: user.email, role: user.role, full_name: user.full_name });
    setAuthCookie(res, token);

    return res.json({
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        created_at: user.created_at
      }
    });
  } catch (err) {
    console.error('[AUTH LOGIN ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر تسجيل الدخول حالياً.' });
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  return res.json({ message: 'تم تسجيل الخروج بنجاح.' });
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const result = await query(
      'SELECT id, full_name, email, role, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'المستخدم غير موجود.' });
    }
    return res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('[AUTH ME ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر جلب بيانات المستخدم.' });
  }
});

module.exports = { router, isValidHttpUrl, DEFAULT_SHEET_URL };
