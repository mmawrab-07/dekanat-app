process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/dekanat_test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-test-secret-test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const service = require('../service');

test('parseLines: bo‘sh satrlarni olib tashlaydi va qiymatlarni kesadi', () => {
  assert.deepEqual(service.parseLines('CV\n\nMotivatsion xat\n Transkript ', 100), ['CV', 'Motivatsion xat', 'Transkript']);
});

test('eligibility: kurs chegarasidan past bo‘lsa mos emas', () => {
  const result = service.eligibility({ kurs: 1 }, { minimal_kurs: 2, maksimal_kurs: 4 }, []);
  assert.equal(result.status, 'mos_emas');
  assert.match(result.reasons.join(' '), /2-kurs/);
});

test('eligibility: GPA yoki til talabi profil ma’lumotida bo‘lmasa qisman mos', () => {
  const result = service.eligibility({ kurs: 2 }, { minimal_kurs: 1, maksimal_kurs: 4 }, [{ nomi: 'IELTS 6.0 talab qilinadi' }]);
  assert.equal(result.status, 'qisman_mos');
});

test('eligibility: kurs talabi bajarilganda mos', () => {
  const result = service.eligibility({ kurs: 3 }, { minimal_kurs: 2, maksimal_kurs: 4 }, []);
  assert.equal(result.status, 'mos');
});
