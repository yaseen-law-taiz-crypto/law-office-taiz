const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const COOKIE_NAME = 'law_office_token';

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (!global.__ephemeralJwtSecret) {
    global.__ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return global.__ephemeralJwtSecret;
}

function signToken(payload) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: 'يلزم تسجيل الدخول للوصول إلى هذه الخدمة.' });
  }
  try {
    req.user = jwt.verify(token, getJwtSecret());
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة أو الرمز غير صالح.' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'ليس لديك صلاحية تنفيذ هذا الإجراء.' });
    }
    return next();
  };
}

function validateSameOriginOrToken(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const origin = req.get('origin');
  const host = req.get('host');
  if (!origin) {
    return next();
  }
  try {
    const originHost = new URL(origin).host;
    const allowedExtra = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (originHost === host || allowedExtra.includes(origin)) {
      return next();
    }
    return res.status(403).json({ error: 'تم رفض الطلب بسبب عدم تطابق مصدر الطلب (CSRF check).' });
  } catch (e) {
    return res.status(403).json({ error: 'مصدر الطلب غير صالح.' });
  }
}

module.exports = {
  COOKIE_NAME,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  requireRole,
  validateSameOriginOrToken
};
