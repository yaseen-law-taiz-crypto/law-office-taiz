const express = require('express');
const crypto = require('crypto');
const pool = require('../db/pool');
const {
  COOKIE_NAME,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  validateSameOriginOrToken
} = require('../middleware/auth');

const router = express.Router();

function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

// تسجيل مستخدم جديد (افتراضياً بصلاحية client)
router.post('/register', validateSameOriginOrToken, async (req, res) => {
  try {
    const { full_name, email, phone, password } = req.body || {};

    if (!full_name || !email || !password) {
      return res.status(400).json({ error: 'الاسم الكامل والبريد الإلكتروني وكلمة المرور مطلوبة.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' });
    }

    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'البريد الإلكتروني مسجل مسبقاً.' });
    }

    const passwordHash = hashPassword(String(password));
    const result = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, 'client')
       RETURNING id, full_name, email, phone, role, created_at`,
      [String(full_name).trim(), normalizedEmail, phone ? String(phone).trim() : null, passwordHash]
    );

    const user = result.rows[0];
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    setAuthCookie(res, token);

    return res.status(201).json({
      message: 'تم إنشاء الحساب بنجاح.',
      user
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء إنشاء الحساب.' });
  }
});

// تسجيل الدخول
router.post('/login', validateSameOriginOrToken, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const result = await pool.query(
      'SELECT id, full_name, email, phone, password_hash, role, created_at FROM users WHERE email = $1',
      [normalizedEmail]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    const row = result.rows[0];
    const valid = verifyPassword(String(password), row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    const user = {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      created_at: row.created_at
    };

    const token = signToken({ id: user.id, role: user.role, email: user.email });
    setAuthCookie(res, token);

    return res.json({
      message: 'تم تسجيل الدخول بنجاح.',
      user
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الدخول.' });
  }
});

// تسجيل الخروج
router.post('/logout', validateSameOriginOrToken, (req, res) => {
  clearAuthCookie(res);
  return res.json({ message: 'تم تسجيل الخروج بنجاح.' });
});

// جلب بيانات المستخدم الحالي
router.get('/me', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, full_name, email, phone, role, created_at FROM users WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      clearAuthCookie(res);
      return res.status(401).json({ error: 'الحساب غير موجود.' });
    }

    return res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('Me error:', err);
    return res.status(500).json({ error: 'تعذر جلب بيانات المستخدم.' });
  }
});

module.exports = {
  router,
  COOKIE_NAME
};
