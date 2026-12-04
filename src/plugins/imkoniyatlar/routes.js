const express = require('express');
const { z } = require('zod');
const db = require('../../db/pool');
const { ah, flash, idParam, AppError, zodErrors } = require('../../lib/http');
const { requireRole } = require('../../middleware/rbac');
const { userScope } = require('../../lib/scope');
const { today } = require('../../lib/time');
const service = require('./service');

const router = express.Router();
const STUDENT_ROLES = ['student'];
const VIEW_ROLES = ['student', 'teacher', 'tyutor', 'xodim', 'dekanat', 'admin'];
const MANAGE_ROLES = ['admin', 'dekanat'];

const formSchema = z.object({
  kategoriya_id: z.coerce.number().int().positive(),
  sarlavha: z.string().trim().min(3).max(200),
  qisqa_tavsif: z.string().trim().min(5).max(500),
  toliq_tavsif: z.string().trim().min(10).max(12000),
  tashkilot: z.string().trim().min(2).max(200),
  davlat: z.string().trim().max(100).optional().or(z.literal('')),
  yonalish: z.string().trim().max(160).optional().or(z.literal('')),
  fakultet_id: z.union([z.coerce.number().int().positive(), z.literal('')]).optional(),
  minimal_kurs: z.union([z.coerce.number().int().min(1).max(6), z.literal('')]).optional(),
  maksimal_kurs: z.union([z.coerce.number().int().min(1).max(6), z.literal('')]).optional(),
  deadline: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/).refine(validDate, 'Sana noto‘g‘ri').optional(),
  boshlanish_sana: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/).refine(validDate, 'Sana noto‘g‘ri').optional(),
  tugash_sana: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/).refine(validDate, 'Sana noto‘g‘ri').optional(),
  moliyaviy_miqdor: z.preprocess((v) => v === '' || v === undefined ? undefined : v, z.coerce.number().nonnegative().optional()),
  valyuta: z.string().trim().length(3).default('UZS'),
  tashqi_havola: z.string().trim().url().refine((v) => /^https?:\/\//i.test(v)).optional().or(z.literal('')),
  aloqa: z.string().trim().max(300).optional().or(z.literal('')),
  status: z.enum(['qoralama', 'tekshiruvda', 'faol', 'rad_etildi', 'arxiv']).default('qoralama'),
  talablar: z.string().max(9000).optional(),
  hujjatlar: z.string().max(6000).optional(),
}).superRefine((v, ctx) => {
  if (v.minimal_kurs && v.maksimal_kurs && v.minimal_kurs > v.maksimal_kurs) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maksimal_kurs'], message: 'Maksimal kurs minimal kursdan kichik bo‘lishi mumkin emas.' });
  }
  if (v.boshlanish_sana && v.tugash_sana && v.boshlanish_sana > v.tugash_sana) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tugash_sana'], message: 'Tugash sanasi boshlanish sanasidan oldin bo‘lmasligi kerak.' });
  }
});

function validDate(value) {
  if (!value) return true;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function parseForm(req) {
  const parsed = formSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(Object.values(zodErrors(parsed.error)).join(' '));
  return parsed.data;
}

async function facultyOptions(req) {
  if (req.user.role === 'dekanat') {
    const scope = await userScope(req.user, req);
    return scope.fakultetId ? db.query('SELECT id, nomi FROM bolimlar WHERE id=$1', [scope.fakultetId]).then((r) => r.rows) : [];
  }
  const { rows } = await db.query("SELECT id, nomi FROM bolimlar WHERE turi='fakultet' AND status ORDER BY nomi");
  return rows;
}

router.get('/imkoniyatlar', requireRole(...VIEW_ROLES), ah(async (req, res) => {
  const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
  const f = {
    q: String(req.query.q || '').slice(0, 100),
    kategoriya: String(req.query.kategoriya || '').slice(0, 80),
    davlat: String(req.query.davlat || '').slice(0, 100),
    kurs: /^[1-6]$/.test(String(req.query.kurs || '')) ? String(req.query.kurs) : '',
  };
  const [data, kategoriyalar] = await Promise.all([
    service.list({ user: req.user, ...f, page, req }), service.categories(),
  ]);
  res.render('imkoniyatlar/index', { title: 'Talaba imkoniyatlari', ...data, f, kategoriyalar, today: today() });
}));

router.get('/imkoniyatlar/stipendiyalar', requireRole(...VIEW_ROLES), (req, res) => res.redirect('/imkoniyatlar?kategoriya=stipendiyalar'));
router.get('/imkoniyatlar/grantlar', requireRole(...VIEW_ROLES), (req, res) => res.redirect('/imkoniyatlar?kategoriya=grantlar'));
router.get('/imkoniyatlar/tanlovlar', requireRole(...VIEW_ROLES), (req, res) => res.redirect('/imkoniyatlar?kategoriya=tanlovlar'));
router.get('/imkoniyatlar/amaliyotlar', requireRole(...VIEW_ROLES), (req, res) => res.redirect('/imkoniyatlar?kategoriya=amaliyotlar'));

router.get('/imkoniyatlar/saqlanganlar', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  const { rows } = await db.query(
    `SELECT e.*, k.nomi AS kategoriya FROM imkoniyatlar_saqlanganlar s
       JOIN imkoniyatlar_elonlar e ON e.id=s.elon_id JOIN imkoniyatlar_kategoriyalar k ON k.id=e.kategoriya_id
      WHERE s.student_id=$1 ORDER BY e.deadline NULLS LAST, s.created_at DESC`, [req.user.id],
  );
  res.render('imkoniyatlar/saved', { title: 'Saqlangan imkoniyatlar', rows, today: today() });
}));

router.get('/imkoniyatlar/arizalarim', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  const { rows } = await db.query(
    `SELECT a.*, e.sarlavha, e.tashkilot, e.deadline, k.nomi AS kategoriya
       FROM imkoniyatlar_arizalar a JOIN imkoniyatlar_elonlar e ON e.id=a.elon_id
       JOIN imkoniyatlar_kategoriyalar k ON k.id=e.kategoriya_id
      WHERE a.student_id=$1 ORDER BY a.updated_at DESC`, [req.user.id],
  );
  res.render('imkoniyatlar/applications', { title: 'Mening arizalarim', rows, statuses: service.APPLICATION_STATUSES });
}));

router.get('/imkoniyatlar/kalendar', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  const { rows } = await db.query(
    `SELECT e.id, e.sarlavha, e.deadline, e.tashkilot, 'deadline' AS turi
       FROM imkoniyatlar_saqlanganlar s JOIN imkoniyatlar_elonlar e ON e.id=s.elon_id
      WHERE s.student_id=$1 AND e.deadline IS NOT NULL AND e.deadline >= $2::date
      UNION ALL
     SELECT e.id, e.sarlavha, e.deadline, e.tashkilot, 'ariza' AS turi
       FROM imkoniyatlar_arizalar a JOIN imkoniyatlar_elonlar e ON e.id=a.elon_id
      WHERE a.student_id=$1 AND e.deadline IS NOT NULL AND e.deadline >= $2::date
      ORDER BY deadline`, [req.user.id, today()],
  );
  res.render('imkoniyatlar/calendar', { title: 'Muddatlar kalendari', rows });
}));

router.get('/imkoniyatlar/:id', requireRole(...VIEW_ROLES), ah(async (req, res) => {
  const id = idParam(req.params.id);
  const elon = await service.get(id, req.user, req);
  let eligibility = null;
  if (req.user.role === 'student') {
    const { rows: [student] } = await db.query('SELECT guruh, kurs FROM student_info WHERE user_id=$1', [req.user.id]);
    eligibility = student ? service.eligibility(student, elon, elon.talablar) : { status: 'qisman_mos', reasons: ['Talaba profili topilmadi; moslikni qo‘lda tekshiring.'] };
  }
  res.render('imkoniyatlar/detail', { title: elon.sarlavha, elon, eligibility, isStudent: req.user.role === 'student' });
}));

router.post('/imkoniyatlar/saqlash/:id', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  await service.save(req.user.id, idParam(req.params.id), req);
  flash(req, 'ok', 'Imkoniyat saqlandi.');
  res.redirect(`/imkoniyatlar/${idParam(req.params.id)}`);
}));
router.post('/imkoniyatlar/saqlanganlardan-ochirish/:id', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  await service.unsave(req.user.id, idParam(req.params.id), req);
  flash(req, 'ok', 'Saqlanganlardan olib tashlandi.');
  res.redirect(req.get('Referer')?.startsWith('/') ? req.get('Referer') : '/imkoniyatlar/saqlanganlar');
}));
router.post('/imkoniyatlar/ariza-yaratish/:id', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  await service.createApplication(req.user.id, idParam(req.params.id), req);
  flash(req, 'ok', 'Ariza kuzatuv ro‘yxatiga qo‘shildi. Rasmiy topshirish tashqi tashkilot saytida amalga oshiriladi.');
  res.redirect('/imkoniyatlar/arizalarim');
}));
router.post('/imkoniyatlar/ariza-holati/:id', requireRole(...STUDENT_ROLES), ah(async (req, res) => {
  const status = String(req.body.status || '');
  const izoh = String(req.body.izoh || '').slice(0, 1000);
  await service.updateApplication(req.user.id, idParam(req.params.id), status, izoh, req);
  flash(req, 'ok', 'Ariza holati yangilandi.');
  res.redirect('/imkoniyatlar/arizalarim');
}));

router.get('/admin/imkoniyatlar', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const data = await service.list({ user: req.user, page: 1, limit: 100, includeInactive: true, req });
  res.render('imkoniyatlar/admin/index', { title: 'Imkoniyatlarni boshqarish', ...data });
}));
router.get('/admin/imkoniyatlar/yangi', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const [kategoriyalar, fakultetlar] = await Promise.all([service.categories(), facultyOptions(req)]);
  res.render('imkoniyatlar/admin/form', { title: 'Yangi imkoniyat', isNew: true, kategoriyalar, fakultetlar, e: { status: 'qoralama', valyuta: 'UZS' }, role: req.user.role });
}));
router.post('/admin/imkoniyatlar/yangi', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const data = parseForm(req);
  const elon = await service.createElon(req.user, data, req);
  flash(req, 'ok', 'Imkoniyat yaratildi.');
  res.redirect(`/admin/imkoniyatlar/tahrirlash/${elon.id}`);
}));
router.get('/admin/imkoniyatlar/tahrirlash/:id', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const id = idParam(req.params.id);
  await service.getManageable(id, req.user, req);
  const fullElon = await service.get(id, req.user, req);
  const [kategoriyalar, fakultetlar] = await Promise.all([service.categories(), facultyOptions(req)]);
  res.render('imkoniyatlar/admin/form', {
    title: 'Imkoniyatni tahrirlash', isNew: false, kategoriyalar, fakultetlar, e: {
      ...fullElon, talablar: fullElon.talablar.map((t) => t.nomi).join('\n'), hujjatlar: fullElon.hujjatlar.map((h) => h.nomi).join('\n'),
    }, role: req.user.role,
  });
}));
router.post('/admin/imkoniyatlar/tahrirlash/:id', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const id = idParam(req.params.id);
  const data = parseForm(req);
  await service.updateElon(req.user, id, data, req);
  flash(req, 'ok', 'Imkoniyat yangilandi.');
  res.redirect(`/admin/imkoniyatlar/tahrirlash/${id}`);
}));
router.post('/admin/imkoniyatlar/status/:id', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  await service.setStatus(req.user, idParam(req.params.id), String(req.body.status || ''), req);
  flash(req, 'ok', 'E’lon holati yangilandi.');
  res.redirect('/admin/imkoniyatlar');
}));
router.get('/admin/imkoniyatlar/kategoriyalar', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM imkoniyatlar_kategoriyalar ORDER BY tartib, nomi');
  res.render('imkoniyatlar/admin/categories', { title: 'Kategoriyalar', rows });
}));
router.post('/admin/imkoniyatlar/kategoriyalar', requireRole('admin'), ah(async (req, res) => {
  const schema = z.object({ nomi: z.string().trim().min(2).max(100), slug: z.string().trim().regex(/^[a-z0-9-]{2,80}$/), tavsif: z.string().max(500).optional(), tartib: z.coerce.number().int().min(0).max(1000).default(0) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new AppError('Kategoriya ma’lumotlarini to‘g‘ri kiriting.');
  await service.createCategory(parsed.data, req);
  flash(req, 'ok', 'Kategoriya yaratildi.');
  res.redirect('/admin/imkoniyatlar/kategoriyalar');
}));
router.post('/admin/imkoniyatlar/kategoriyalar/:id/status', requireRole('admin'), ah(async (req, res) => {
  await service.toggleCategory(idParam(req.params.id), req.body.faol === 'true', req);
  flash(req, 'ok', 'Kategoriya holati yangilandi.');
  res.redirect('/admin/imkoniyatlar/kategoriyalar');
}));
router.get('/admin/imkoniyatlar/statistika', requireRole(...MANAGE_ROLES), ah(async (req, res) => {
  const { stat, categoriesStat } = await service.dashboardStats(req.user, req);
  res.render('imkoniyatlar/admin/statistics', { title: 'Imkoniyatlar statistikasi', stat, categoriesStat });
}));

module.exports = router;
