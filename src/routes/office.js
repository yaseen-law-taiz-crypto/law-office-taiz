const express = require('express');
const { query } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');
const { isValidHttpUrl, DEFAULT_SHEET_URL } = require('./auth');

const router = express.Router();

router.get('/structure', async (req, res) => {
  try {
    const result = await query('SELECT id, title, badge FROM office_structure ORDER BY id ASC');
    return res.json({ items: result.rows });
  } catch (err) {
    return res.json({
      items: [
        { id: 1, title: '1. لوحة التحكم والمتابعة التنفيذية', badge: 'KPIs' },
        { id: 2, title: '2. سجل الموكلين والوكالات', badge: 'CL-001' },
        { id: 3, title: '3. سجل القضايا والملفات المفتوحة', badge: 'القضايا' },
        { id: 4, title: '4. الجلسات والمواعيد الحتمية والطعون', badge: 'المواعيد' },
        { id: 5, title: '5. الحسابات والأتعاب والمصروفات', badge: 'المالية' },
        { id: 6, title: '6. ردود النموذج 1 (الواردة من الجوال)', badge: 'تلقائي' }
      ]
    });
  }
});

router.get('/settings', requireAuth, async (req, res) => {
  try {
    const result = await query(
      'SELECT form_url, sheet_url, docs_url, updated_at FROM office_settings WHERE user_id = $1',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.json({
        settings: {
          form_url: '',
          sheet_url: DEFAULT_SHEET_URL,
          docs_url: ''
        }
      });
    }
    return res.json({ settings: result.rows[0] });
  } catch (err) {
    console.error('[GET SETTINGS ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر تحميل الإعدادات من قاعدة البيانات.' });
  }
});

router.put('/settings', requireAuth, async (req, res) => {
  try {
    const formUrl = String(req.body.form_url || '').trim();
    const sheetUrl = String(req.body.sheet_url || '').trim() || DEFAULT_SHEET_URL;
    const docsUrl = String(req.body.docs_url || '').trim();

    if (!isValidHttpUrl(formUrl) || !isValidHttpUrl(sheetUrl) || !isValidHttpUrl(docsUrl)) {
      return res.status(400).json({ error: 'يجب أن تبدأ جميع الروابط بـ http:// أو https://' });
    }

    const saved = await query(
      `INSERT INTO office_settings (user_id, form_url, sheet_url, docs_url, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         form_url = EXCLUDED.form_url,
         sheet_url = EXCLUDED.sheet_url,
         docs_url = EXCLUDED.docs_url,
         updated_at = NOW()
       RETURNING form_url, sheet_url, docs_url, updated_at`,
      [req.user.id, formUrl, sheetUrl, docsUrl]
    );

    return res.json({
      message: 'تم حفظ روابط ملفات المكتب في قاعدة البيانات بنجاح.',
      settings: saved.rows[0]
    });
  } catch (err) {
    console.error('[PUT SETTINGS ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر حفظ الروابط في قاعدة البيانات.' });
  }
});

router.get('/entries', requireAuth, async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const result = isAdmin
      ? await query(
          `SELECT e.id, e.file_code, e.entry_type, e.details, e.amount, e.created_at, u.full_name AS creator_name
           FROM quick_entries e
           LEFT JOIN users u ON u.id = e.user_id
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT 100`
        )
      : await query(
          `SELECT e.id, e.file_code, e.entry_type, e.details, e.amount, e.created_at, u.full_name AS creator_name
           FROM quick_entries e
           LEFT JOIN users u ON u.id = e.user_id
           WHERE e.user_id = $1
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT 100`,
          [req.user.id]
        );

    return res.json({ entries: result.rows });
  } catch (err) {
    console.error('[GET ENTRIES ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر جلب القيود من قاعدة البيانات.' });
  }
});

router.post('/entries', requireAuth, async (req, res) => {
  try {
    const fileCode = String(req.body.file_code || '').trim();
    const entryType = String(req.body.entry_type || '').trim();
    const details = String(req.body.details || '').trim();
    const rawAmount = req.body.amount;

    const allowedTypes = [
      'موكل جديد',
      'قضية جديدة',
      'جلسة جديدة',
      'دفعة مالية/مصروفات'
    ];

    if (!fileCode || fileCode.length > 100) {
      return res.status(400).json({ error: 'يرجى إدخال كود ملف القضية أو الموكل.' });
    }
    if (!allowedTypes.includes(entryType)) {
      return res.status(400).json({ error: 'يرجى اختيار نوع قيد صحيح.' });
    }
    if (details.length > 2000) {
      return res.status(400).json({ error: 'البيان طويل جداً.' });
    }

    let amount = null;
    if (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '') {
      const parsed = Number(rawAmount);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'المبلغ يجب أن يكون رقماً موجباً.' });
      }
      amount = parsed;
    }

    const inserted = await query(
      `INSERT INTO quick_entries (user_id, file_code, entry_type, details, amount)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, file_code, entry_type, details, amount, created_at`,
      [req.user.id, fileCode, entryType, details, amount]
    );

    return res.status(201).json({
      message: 'تم تسجيل القيد في قاعدة البيانات بنجاح.',
      entry: inserted.rows[0]
    });
  } catch (err) {
    console.error('[POST ENTRY ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر حفظ القيد في قاعدة البيانات.' });
  }
});

router.delete('/entries/:id', requireAuth, async (req, res) => {
  try {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
      return res.status(400).json({ error: 'معرف القيد غير صالح.' });
    }

    const found = await query('SELECT id, user_id FROM quick_entries WHERE id = $1', [entryId]);
    if (found.rows.length === 0) {
      return res.status(404).json({ error: 'القيد غير موجود.' });
    }

    if (req.user.role !== 'admin' && found.rows[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'غير مسموح بحذف قيد يخص مستخدماً آخر.' });
    }

    await query('DELETE FROM quick_entries WHERE id = $1', [entryId]);
    return res.json({ message: 'تم حذف القيد بنجاح.' });
  } catch (err) {
    console.error('[DELETE ENTRY ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر حذف القيد.' });
  }
});

router.get('/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const result = await query('SELECT id, full_name, email, role, created_at FROM users ORDER BY id ASC');
    return res.json({ users: result.rows });
  } catch (err) {
    console.error('[GET USERS ERROR]', err.message);
    return res.status(500).json({ error: 'تعذر جلب قائمة المستخدمين.' });
  }
});

module.exports = router;
