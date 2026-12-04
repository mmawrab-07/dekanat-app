const db = require('../../db/pool');
const { AppError, notFound } = require('../../lib/http');
const { audit } = require('../../lib/audit');
const { today } = require('../../lib/time');

const ACTIVE_STATUSES = ['faol'];
const APPLICATION_STATUSES = [
  'rejalashtirilgan', 'tayyorlanmoqda', 'topshirildi', 'korib_chiqilmoqda',
  'qoshimcha_hujjat_sorildi', 'qabul_qilindi', 'rad_etildi', 'bekor_qilindi',
];

async function categories() {
  const { rows } = await db.query(
    'SELECT id, nomi, slug, tavsif FROM imkoniyatlar_kategoriyalar WHERE faol ORDER BY tartib, nomi',
  );
  return rows;
}

async function list({ user, q = '', kategoriya = '', davlat = '', kurs = '', page = 1, limit = 12, includeInactive = false, req }) {
  const values = [];
  const where = [];
  if (!includeInactive || user.role === 'student' || user.role === 'teacher' || user.role === 'tyutor' || user.role === 'xodim') {
    where.push("e.status = 'faol'", '(e.deadline IS NULL OR e.deadline >= $1::date)');
    values.push(today());
  }
  if (q) {
    values.push(`%${q}%`);
    const n = values.length;
    where.push(`(e.sarlavha ILIKE $${n} OR e.qisqa_tavsif ILIKE $${n} OR e.tashkilot ILIKE $${n} OR e.yonalish ILIKE $${n})`);
  }
  if (kategoriya) {
    values.push(kategoriya);
    where.push(`k.slug = $${values.length}`);
  }
  if (davlat) {
    values.push(`%${davlat}%`);
    where.push(`e.davlat ILIKE $${values.length}`);
  }
  if (kurs) {
    values.push(Number(kurs));
    const n = values.length;
    where.push(`(e.minimal_kurs IS NULL OR e.minimal_kurs <= $${n}) AND (e.maksimal_kurs IS NULL OR e.maksimal_kurs >= $${n})`);
  }
  if (user.role === 'dekanat') {
    const { userScope } = require('../../lib/scope');
    const scope = await userScope(user, req);
    values.push(scope.fakultetId || -1);
    where.push(`(e.fakultet_id = $${values.length} OR e.fakultet_id IS NULL)`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await db.query(
    `SELECT count(*)::int AS jami FROM imkoniyatlar_elonlar e JOIN imkoniyatlar_kategoriyalar k ON k.id = e.kategoriya_id ${clause}`,
    values,
  );
  const offset = (page - 1) * limit;
  const dataValues = [...values, limit, offset];
  const { rows } = await db.query(
    `SELECT e.*, k.nomi AS kategoriya, k.slug AS kategoriya_slug,
            (SELECT count(*)::int FROM imkoniyatlar_saqlanganlar s WHERE s.elon_id = e.id) AS saqlaganlar
       FROM imkoniyatlar_elonlar e JOIN imkoniyatlar_kategoriyalar k ON k.id = e.kategoriya_id
       ${clause} ORDER BY e.deadline NULLS LAST, e.created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    dataValues,
  );
  return { rows, jami: count.rows[0].jami, page, pages: Math.max(1, Math.ceil(count.rows[0].jami / limit)) };
}

async function get(id, user, req) {
  const values = [id];
  let scope = '';
  if (user.role === 'dekanat') {
    const { userScope } = require('../../lib/scope');
    const s = await userScope(user, req);
    values.push(s.fakultetId || -1);
    scope = ` AND (e.fakultet_id = $2 OR e.fakultet_id IS NULL)`;
  }
  const { rows } = await db.query(
    `SELECT e.*, k.nomi AS kategoriya, k.slug AS kategoriya_slug,
            u.familiya AS muallif_familiya, u.ism AS muallif_ism
       FROM imkoniyatlar_elonlar e JOIN imkoniyatlar_kategoriyalar k ON k.id = e.kategoriya_id
       JOIN users u ON u.id = e.created_by WHERE e.id = $1${scope}`,
    values,
  );
  const elon = rows[0];
  if (!elon) throw notFound('Imkoniyat topilmadi');
  if (!['admin', 'dekanat'].includes(user.role) && (elon.status !== 'faol' || (elon.deadline && elon.deadline < today()))) throw notFound('Imkoniyat topilmadi');
  const [talablar, hujjatlar, saved, application] = await Promise.all([
    db.query('SELECT * FROM imkoniyatlar_talablar WHERE elon_id = $1 ORDER BY tartib, id', [id]),
    db.query('SELECT * FROM imkoniyatlar_hujjatlar WHERE elon_id = $1 ORDER BY tartib, id', [id]),
    user.role === 'student' ? db.query('SELECT 1 FROM imkoniyatlar_saqlanganlar WHERE student_id = $1 AND elon_id = $2', [user.id, id]) : Promise.resolve({ rows: [] }),
    user.role === 'student' ? db.query('SELECT * FROM imkoniyatlar_arizalar WHERE student_id = $1 AND elon_id = $2', [user.id, id]) : Promise.resolve({ rows: [] }),
  ]);
  return { ...elon, talablar: talablar.rows, hujjatlar: hujjatlar.rows, saved: saved.rows.length > 0, application: application.rows[0] || null };
}

function eligibility(student, elon, talablar) {
  const reasons = [];
  let mismatch = false;
  let unknown = false;
  if (elon.minimal_kurs && student.kurs < elon.minimal_kurs) { mismatch = true; reasons.push(`Kamida ${elon.minimal_kurs}-kurs talab qilinadi.`); }
  if (elon.maksimal_kurs && student.kurs > elon.maksimal_kurs) { mismatch = true; reasons.push(`Ko‘pi bilan ${elon.maksimal_kurs}-kurs talab qilinadi.`); }
  for (const t of talablar) {
    if (/gpa|til darajasi|ielts|toefl/i.test(t.nomi)) unknown = true;
  }
  if (!reasons.length) reasons.push('Kurs bo‘yicha cheklov aniqlanmadi.');
  if (unknown) reasons.push('Ayrim talablar profil ma’lumotlarida mavjud emas; ularni alohida tekshiring.');
  return { status: mismatch ? 'mos_emas' : unknown ? 'qisman_mos' : 'mos', reasons };
}

async function save(studentId, elonId, req) {
  const { rows } = await db.query("SELECT id FROM imkoniyatlar_elonlar WHERE id = $1 AND status = 'faol' AND (deadline IS NULL OR deadline >= $2::date)", [elonId, today()]);
  if (!rows[0]) throw notFound('Faol imkoniyat topilmadi');
  await db.query('INSERT INTO imkoniyatlar_saqlanganlar (student_id, elon_id) VALUES ($1, $2) ON CONFLICT (student_id, elon_id) DO NOTHING', [studentId, elonId]);
  await audit({ req, amal: 'imkoniyatlar.save', obyekt: 'imkoniyatlar_elonlar', obyektId: elonId });
}

async function unsave(studentId, elonId, req) {
  await db.query('DELETE FROM imkoniyatlar_saqlanganlar WHERE student_id = $1 AND elon_id = $2', [studentId, elonId]);
  await audit({ req, amal: 'imkoniyatlar.unsave', obyekt: 'imkoniyatlar_elonlar', obyektId: elonId });
}

async function createApplication(studentId, elonId, req) {
  const { rows: [elon] } = await db.query("SELECT id, deadline FROM imkoniyatlar_elonlar WHERE id = $1 AND status = 'faol'", [elonId]);
  if (!elon || (elon.deadline && elon.deadline < today())) throw new AppError('Bu imkoniyat uchun ariza qaydi yaratib bo‘lmaydi. Muddat tugagan yoki e’lon faol emas.', 400);
  try {
    return await db.tx(async (client) => {
      const { rows: [application] } = await client.query(
        `INSERT INTO imkoniyatlar_arizalar (student_id, elon_id, status)
         VALUES ($1, $2, 'rejalashtirilgan') RETURNING *`, [studentId, elonId],
      );
      await client.query(
        `INSERT INTO imkoniyatlar_ariza_tarix (ariza_id, eski_status, yangi_status, izoh, changed_by)
         VALUES ($1, NULL, 'rejalashtirilgan', 'Ariza rejasi yaratildi', $2)`, [application.id, studentId],
      );
      await audit({ client, req, amal: 'imkoniyatlar.application.create', obyekt: 'imkoniyatlar_arizalar', obyektId: application.id });
      return application;
    });
  } catch (e) {
    if (e.code === '23505') throw new AppError('Bu imkoniyat uchun ariza qaydi avval yaratilgan.', 409);
    throw e;
  }
}

async function updateApplication(studentId, applicationId, status, izoh, req) {
  if (!APPLICATION_STATUSES.includes(status)) throw new AppError('Ariza holati noto‘g‘ri.');
  return db.tx(async (client) => {
    const { rows: [old] } = await client.query('SELECT * FROM imkoniyatlar_arizalar WHERE id = $1 AND student_id = $2 FOR UPDATE', [applicationId, studentId]);
    if (!old) throw notFound('Ariza topilmadi');
    const { rows: [updated] } = await client.query(
      `UPDATE imkoniyatlar_arizalar SET status = $1, izoh = $2,
              topshirilgan_sana = CASE WHEN $1 = 'topshirildi' AND topshirilgan_sana IS NULL THEN $3::date ELSE topshirilgan_sana END,
              updated_at = NOW() WHERE id = $4 RETURNING *`, [status, izoh || null, today(), applicationId],
    );
    await client.query(
      `INSERT INTO imkoniyatlar_ariza_tarix (ariza_id, eski_status, yangi_status, izoh, changed_by)
       VALUES ($1, $2, $3, $4, $5)`, [applicationId, old.status, status, izoh || null, studentId],
    );
    await audit({ client, req, amal: 'imkoniyatlar.application.update', obyekt: 'imkoniyatlar_arizalar', obyektId: applicationId, eski: old, yangi: updated });
    return updated;
  });
}

function parseLines(value, maxLength) {
  return String(value || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 30).map((s) => s.slice(0, maxLength));
}

async function replaceChildren(client, table, elonId, values, kind) {
  await client.query(`DELETE FROM ${table} WHERE elon_id = $1`, [elonId]);
  for (let i = 0; i < values.length; i++) {
    if (kind === 'talab') await client.query('INSERT INTO imkoniyatlar_talablar (elon_id, nomi, tartib) VALUES ($1, $2, $3)', [elonId, values[i], i]);
    else await client.query('INSERT INTO imkoniyatlar_hujjatlar (elon_id, nomi, tartib) VALUES ($1, $2, $3)', [elonId, values[i], i]);
  }
}

async function createElon(actor, data, req) {
  const category = await db.query('SELECT id FROM imkoniyatlar_kategoriyalar WHERE id=$1 AND faol', [data.kategoriya_id]);
  if (!category.rows[0]) throw new AppError('Faol kategoriyani tanlang.');
  let facultyId = data.fakultet_id || null;
  if (actor.role === 'dekanat') {
    const { userScope } = require('../../lib/scope');
    facultyId = (await userScope(actor, req)).fakultetId;
    if (!facultyId) throw new AppError('Fakultet doirasi aniqlanmadi.', 403);
  }
  return db.tx(async (client) => {
    const { rows: [elon] } = await client.query(
      `INSERT INTO imkoniyatlar_elonlar
       (kategoriya_id, sarlavha, qisqa_tavsif, toliq_tavsif, tashkilot, davlat, yonalish, fakultet_id,
        minimal_kurs, maksimal_kurs, deadline, boshlanish_sana, tugash_sana, moliyaviy_miqdor, valyuta, tashqi_havola, aloqa, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [data.kategoriya_id, data.sarlavha, data.qisqa_tavsif, data.toliq_tavsif, data.tashkilot, data.davlat || null, data.yonalish || null,
        facultyId, data.minimal_kurs || null, data.maksimal_kurs || null, data.deadline || null, data.boshlanish_sana || null,
        data.tugash_sana || null, data.moliyaviy_miqdor || null, data.valyuta || 'UZS', data.tashqi_havola || null,
        data.aloqa || null, data.status || 'qoralama', actor.id],
    );
    await replaceChildren(client, 'imkoniyatlar_talablar', elon.id, parseLines(data.talablar, 300), 'talab');
    await replaceChildren(client, 'imkoniyatlar_hujjatlar', elon.id, parseLines(data.hujjatlar, 200), 'hujjat');
    await audit({ client, req, amal: 'imkoniyatlar.create', obyekt: 'imkoniyatlar_elonlar', obyektId: elon.id, yangi: elon });
    return elon;
  });
}

async function updateElon(actor, id, data, req) {
  const category = await db.query('SELECT id FROM imkoniyatlar_kategoriyalar WHERE id=$1 AND faol', [data.kategoriya_id]);
  if (!category.rows[0]) throw new AppError('Faol kategoriyani tanlang.');
  const old = await getManageable(id, actor, req);
  return db.tx(async (client) => {
    const facultyId = actor.role === 'dekanat' ? old.fakultet_id : (data.fakultet_id || null);
    const { rows: [updated] } = await client.query(
      `UPDATE imkoniyatlar_elonlar SET kategoriya_id=$1, sarlavha=$2, qisqa_tavsif=$3, toliq_tavsif=$4,
       tashkilot=$5, davlat=$6, yonalish=$7, fakultet_id=$8, minimal_kurs=$9, maksimal_kurs=$10,
       deadline=$11, boshlanish_sana=$12, tugash_sana=$13, moliyaviy_miqdor=$14, valyuta=$15,
       tashqi_havola=$16, aloqa=$17, status=$18, updated_at=NOW() WHERE id=$19 RETURNING *`,
      [data.kategoriya_id, data.sarlavha, data.qisqa_tavsif, data.toliq_tavsif, data.tashkilot, data.davlat || null,
        data.yonalish || null, facultyId, data.minimal_kurs || null, data.maksimal_kurs || null, data.deadline || null,
        data.boshlanish_sana || null, data.tugash_sana || null, data.moliyaviy_miqdor || null, data.valyuta || 'UZS',
        data.tashqi_havola || null, data.aloqa || null, data.status || 'qoralama', id],
    );
    await replaceChildren(client, 'imkoniyatlar_talablar', id, parseLines(data.talablar, 300), 'talab');
    await replaceChildren(client, 'imkoniyatlar_hujjatlar', id, parseLines(data.hujjatlar, 200), 'hujjat');
    await audit({ client, req, amal: 'imkoniyatlar.update', obyekt: 'imkoniyatlar_elonlar', obyektId: id, eski: old, yangi: updated });
    return updated;
  });
}

async function getManageable(id, actor, req) {
  const values = [id];
  let scope = '';
  if (actor.role === 'dekanat') {
    const { userScope } = require('../../lib/scope');
    const s = await userScope(actor, req);
    values.push(s.fakultetId || -1);
    scope = ` AND fakultet_id = $2`;
  }
  const { rows } = await db.query(`SELECT * FROM imkoniyatlar_elonlar WHERE id = $1${scope}`, values);
  if (!rows[0]) throw notFound('Imkoniyat topilmadi yoki boshqarish doirasida emas');
  return rows[0];
}

async function setStatus(actor, id, status, req) {
  const allowed = ['qoralama', 'tekshiruvda', 'faol', 'rad_etildi', 'arxiv'];
  if (!allowed.includes(status)) throw new AppError('E’lon holati noto‘g‘ri.');
  const old = await getManageable(id, actor, req);
  const { rows: [updated] } = await db.query('UPDATE imkoniyatlar_elonlar SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *', [status, id]);
  await audit({ req, amal: 'imkoniyatlar.status', obyekt: 'imkoniyatlar_elonlar', obyektId: id, eski: old, yangi: updated });
  return updated;
}

async function dashboardStats(actor, req) {
  const values = [];
  let scope = '';
  if (actor.role === 'dekanat') {
    const { userScope } = require('../../lib/scope');
    const s = await userScope(actor, req);
    values.push(s.fakultetId || -1);
    scope = ' AND (fakultet_id = $1 OR fakultet_id IS NULL)';
  }
  const { rows: [stat] } = await db.query(
    `SELECT count(*)::int AS jami, count(*) FILTER (WHERE status='faol')::int AS faol,
            count(*) FILTER (WHERE status='qoralama')::int AS qoralama,
            count(*) FILTER (WHERE deadline < $${values.length + 1}::date AND status='faol')::int AS muddati_otgan
       FROM imkoniyatlar_elonlar WHERE TRUE${scope}`,
    [...values, today()],
  );
  const { rows: categoriesStat } = await db.query(
    `SELECT k.nomi, count(e.id)::int AS jami FROM imkoniyatlar_kategoriyalar k
       LEFT JOIN imkoniyatlar_elonlar e ON e.kategoriya_id=k.id${scope ? ' AND (e.fakultet_id = $1 OR e.fakultet_id IS NULL)' : ''}
      GROUP BY k.id ORDER BY k.tartib`, values,
  );
  return { stat, categoriesStat };
}

async function createCategory(data, req) {
  try {
    const { rows: [category] } = await db.query(
      'INSERT INTO imkoniyatlar_kategoriyalar (nomi, slug, tavsif, tartib) VALUES ($1, $2, $3, $4) RETURNING *',
      [data.nomi, data.slug, data.tavsif || null, data.tartib || 0],
    );
    await audit({ req, amal: 'imkoniyatlar.category.create', obyekt: 'imkoniyatlar_kategoriyalar', obyektId: category.id, yangi: category });
    return category;
  } catch (e) {
    if (e.code === '23505') throw new AppError('Bu nom yoki slug bilan kategoriya mavjud.', 409);
    throw e;
  }
}

async function toggleCategory(id, faol, req) {
  const { rows: [category] } = await db.query('UPDATE imkoniyatlar_kategoriyalar SET faol=$1 WHERE id=$2 RETURNING *', [faol, id]);
  if (!category) throw notFound('Kategoriya topilmadi');
  await audit({ req, amal: 'imkoniyatlar.category.status', obyekt: 'imkoniyatlar_kategoriyalar', obyektId: id, yangi: category });
  return category;
}

module.exports = {
  ACTIVE_STATUSES, APPLICATION_STATUSES, categories, list, get, eligibility, save, unsave,
  createApplication, updateApplication, createElon, updateElon, getManageable, setStatus, dashboardStats, createCategory, toggleCategory,
  parseLines,
};
