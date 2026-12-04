CREATE TABLE IF NOT EXISTS imkoniyatlar_kategoriyalar (
  id BIGSERIAL PRIMARY KEY,
  nomi VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(80) NOT NULL UNIQUE,
  tavsif VARCHAR(500),
  tartib INTEGER NOT NULL DEFAULT 0,
  faol BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_elonlar (
  id BIGSERIAL PRIMARY KEY,
  kategoriya_id BIGINT NOT NULL REFERENCES imkoniyatlar_kategoriyalar(id),
  sarlavha VARCHAR(200) NOT NULL,
  qisqa_tavsif VARCHAR(500) NOT NULL,
  toliq_tavsif TEXT NOT NULL,
  tashkilot VARCHAR(200) NOT NULL,
  davlat VARCHAR(100),
  yonalish VARCHAR(160),
  fakultet_id BIGINT REFERENCES bolimlar(id) ON DELETE RESTRICT,
  minimal_kurs SMALLINT CHECK (minimal_kurs BETWEEN 1 AND 6),
  maksimal_kurs SMALLINT CHECK (maksimal_kurs BETWEEN 1 AND 6),
  deadline DATE,
  boshlanish_sana DATE,
  tugash_sana DATE,
  moliyaviy_miqdor NUMERIC(14,2) CHECK (moliyaviy_miqdor IS NULL OR moliyaviy_miqdor >= 0),
  valyuta VARCHAR(3) NOT NULL DEFAULT 'UZS',
  tashqi_havola TEXT,
  aloqa VARCHAR(300),
  status VARCHAR(24) NOT NULL DEFAULT 'qoralama'
    CHECK (status IN ('qoralama','tekshiruvda','faol','rad_etildi','muddati_otgan','arxiv')),
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (minimal_kurs IS NULL OR maksimal_kurs IS NULL OR minimal_kurs <= maksimal_kurs),
  CHECK (boshlanish_sana IS NULL OR tugash_sana IS NULL OR boshlanish_sana <= tugash_sana),
  CHECK (tashqi_havola IS NULL OR tashqi_havola ~* '^https?://')
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_talablar (
  id BIGSERIAL PRIMARY KEY,
  elon_id BIGINT NOT NULL REFERENCES imkoniyatlar_elonlar(id) ON DELETE CASCADE,
  nomi VARCHAR(300) NOT NULL,
  majburiy BOOLEAN NOT NULL DEFAULT TRUE,
  tartib INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_hujjatlar (
  id BIGSERIAL PRIMARY KEY,
  elon_id BIGINT NOT NULL REFERENCES imkoniyatlar_elonlar(id) ON DELETE CASCADE,
  nomi VARCHAR(200) NOT NULL,
  izoh VARCHAR(500),
  majburiy BOOLEAN NOT NULL DEFAULT TRUE,
  tartib INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_saqlanganlar (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  elon_id BIGINT NOT NULL REFERENCES imkoniyatlar_elonlar(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, elon_id)
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_arizalar (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  elon_id BIGINT NOT NULL REFERENCES imkoniyatlar_elonlar(id) ON DELETE CASCADE,
  status VARCHAR(32) NOT NULL DEFAULT 'rejalashtirilgan'
    CHECK (status IN ('rejalashtirilgan','tayyorlanmoqda','topshirildi','korib_chiqilmoqda','qoshimcha_hujjat_sorildi','qabul_qilindi','rad_etildi','bekor_qilindi')),
  topshirilgan_sana DATE,
  izoh VARCHAR(1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, elon_id)
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_ariza_tarix (
  id BIGSERIAL PRIMARY KEY,
  ariza_id BIGINT NOT NULL REFERENCES imkoniyatlar_arizalar(id) ON DELETE CASCADE,
  eski_status VARCHAR(32),
  yangi_status VARCHAR(32) NOT NULL,
  izoh VARCHAR(1000),
  changed_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS imkoniyatlar_eslatmalar (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  elon_id BIGINT NOT NULL REFERENCES imkoniyatlar_elonlar(id) ON DELETE CASCADE,
  eslatma_sana DATE NOT NULL,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, elon_id, eslatma_sana)
);

CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_elonlar_status_deadline ON imkoniyatlar_elonlar(status, deadline);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_elonlar_kategoriya ON imkoniyatlar_elonlar(kategoriya_id, status);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_elonlar_fakultet ON imkoniyatlar_elonlar(fakultet_id);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_saqlanganlar_student ON imkoniyatlar_saqlanganlar(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_arizalar_student ON imkoniyatlar_arizalar(student_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_ariza_tarix_ariza ON imkoniyatlar_ariza_tarix(ariza_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_imkoniyatlar_eslatmalar_sana ON imkoniyatlar_eslatmalar(eslatma_sana) WHERE sent_at IS NULL;

INSERT INTO imkoniyatlar_kategoriyalar (nomi, slug, tartib) VALUES
  ('Stipendiyalar', 'stipendiyalar', 1),
  ('Grantlar', 'grantlar', 2),
  ('Tanlovlar', 'tanlovlar', 3),
  ('Amaliyot va internship', 'amaliyotlar', 4),
  ('Xalqaro dasturlar', 'xalqaro-dasturlar', 5),
  ('Olimpiadalar va konferensiyalar', 'olimpiadalar', 6),
  ('Boshqa imkoniyatlar', 'boshqa', 7)
ON CONFLICT (slug) DO NOTHING;
