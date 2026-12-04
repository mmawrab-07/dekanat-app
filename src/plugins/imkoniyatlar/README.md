# Talaba imkoniyatlari — Dekanat App plugin

`imkoniyatlar` plagini universitet talabalari uchun stipendiya, grant, tanlov, amaliyot va xalqaro dasturlar e'lonlarini kataloglash, qidirish, saqlash va ariza jarayonini qayd etish imkonini beradi.

## Rollar

- `student`: faol e'lonlarni ko'radi, filterlaydi, saqlaydi, ariza qaydini yaratadi va o'z arizasi holatini kuzatadi.
- `admin`: barcha e'lonlar va kategoriyalarni boshqaradi, statistika ko'radi.
- `dekanat`: o'z fakultetiga tegishli e'lonlarni boshqaradi; global e'lonlarni ko'rishi mumkin, lekin ularni tahrirlay olmaydi.
- `teacher`, `tyutor`, `xodim`: faol e'lonlarni ko'radi.

## Marshrutlar

### Talaba va ko'rish

- `GET /imkoniyatlar` — katalog, qidiruv va filter.
- `GET /imkoniyatlar/:id` — e'lon tafsiloti va dastlabki moslik tekshiruvi.
- `GET /imkoniyatlar/stipendiyalar`, `/grantlar`, `/tanlovlar`, `/amaliyotlar` — katalog filterlari.
- `GET /imkoniyatlar/saqlanganlar` — saqlangan e'lonlar.
- `POST /imkoniyatlar/saqlash/:id` — saqlash.
- `POST /imkoniyatlar/saqlanganlardan-ochirish/:id` — saqlanganlardan chiqarish.
- `GET /imkoniyatlar/arizalarim` — arizalar kuzatuvi.
- `POST /imkoniyatlar/ariza-yaratish/:id` — ariza qaydi yaratish.
- `POST /imkoniyatlar/ariza-holati/:id` — o'z arizasi holatini yangilash.
- `GET /imkoniyatlar/kalendar` — yaqin deadline'lar.

### Admin/dekanat

- `GET /admin/imkoniyatlar` — e'lonlar ro'yxati.
- `GET|POST /admin/imkoniyatlar/yangi` — yangi e'lon.
- `GET|POST /admin/imkoniyatlar/tahrirlash/:id` — tahrirlash.
- `POST /admin/imkoniyatlar/status/:id` — e'lon holati.
- `GET /admin/imkoniyatlar/kategoriyalar` — kategoriyalar.
- `POST /admin/imkoniyatlar/kategoriyalar` — yangi kategoriya (faqat admin).
- `POST /admin/imkoniyatlar/kategoriyalar/:id/status` — kategoriya faolligi (faqat admin).
- `GET /admin/imkoniyatlar/statistika` — e'lonlar statistikasi.

## Yaratilgan jadvallar

- `imkoniyatlar_kategoriyalar`
- `imkoniyatlar_elonlar`
- `imkoniyatlar_talablar`
- `imkoniyatlar_hujjatlar`
- `imkoniyatlar_saqlanganlar`
- `imkoniyatlar_arizalar`
- `imkoniyatlar_ariza_tarix`
- `imkoniyatlar_eslatmalar`

Barcha yangi obyektlar `imkoniyatlar_` prefiksi yoki `ix_imkoniyatlar_` indeksi prefiksi bilan nomlangan.

## Ishlash

1. Pluginni `src/plugins/imkoniyatlar/` ichida saqlang.
2. Host loyihaning plugin loader'i `index.js` faylidan `router`, `nav` va view papkasini ulashi kerak.
3. `migrations/001_init.sql` migratsiyasi host plugin loader tomonidan bajarilishi kerak.
4. Statik fayllar `/p/imkoniyatlar/app.css` orqali beriladi.

## Muhim integratsiya cheklovi — yuborilgan ZIP

Tekshirilgan `dekanat-app-v2.zip` ichida `src/plugins/` yoki `src/plugins/_namuna/` mavjud emas. `src/app.js` modullarni qo'lda `require()` qiladi, pluginlarni avtomatik topish, plugin view papkalarini ro'yxatga olish yoki plugin migratsiyalarini bajarish mexanizmi ko'rinmadi. `package.json` ichida `plugins:check` skripti ham yo'q.

Shu sababli plugin kodi talab qilingan papka va eksport kontraktiga mos yozilgan bo'lsa-da, aynan yuborilgan ZIP'ga hech qanday asosiy faylni o'zgartirmasdan uni avtomatik ishga tushirib bo'lmaydi. Bu masala host loyihada plugin loader mavjud bo'lgan versiya bilan birlashtirilishi kerak. Talabga muvofiq ushbu plugin topshirig'ida asosiy fayllar o'zgartirilmadi.

## Funksional cheklovlar

- Rasmiy ariza topshirish tashqi tashkilot saytida amalga oshadi. Platforma ariza jarayonini talabaning o'zi kiritadigan kuzatuv yozuvi sifatida saqlaydi; tashqi sayt bilan avtomatik integratsiya mavjud emas.
- GPA va til darajasi asosiy `student_info` jadvalida mavjud emas. Shu sababli moslik tekshiruvi kurs chegaralarini tekshiradi; GPA/IELTS/TOEFL kabi talablar aniqlansa, natijani `qisman_mos` deb belgilaydi.
- Hujjatlar checklist ko'rinishida. Fayl upload, CV builder va avtomatik Telegram deadline eslatmalari ushbu versiyaga kiritilmagan.
- `imkoniyatlar_eslatmalar` jadvali keyingi eslatma worker'i uchun tayyorlangan; bu plugin ichida avtomatik jo'natuvchi cron yo'q.
- `imkoniyatlar_tavsiyalar` jadvali yaratilmagan: tavsiyalar saqlanadigan alohida ma'lumot emas, profil va e'lon talablaridan hisoblanadi.

## Asosiy kodga takliflar

1. `src/plugins/*` ni topadigan loader qo'shish: `index.js` eksporti, router, nav, view dir va public asset yo'llarini ulash.
2. Plugin `migrations/*.sql` fayllarini tartib bo'yicha tranzaksiyada bajarish va qo'llangan migratsiya checksum'larini saqlash.
3. `plugins:check` skriptini qo'shib, prefiks, asosiy jadvalga ta'sir va fayl tuzilishini tekshirish.
4. Plugin view papkalarini Handlebars `views` ro'yxatiga qo'shish; `/p/:plugin/*` static mapping yaratish.
5. E'lon statusini admin/dekanat tomonidan tasdiqlash oqimini qat'iy ajratish; tashqi manba URL va e'lonning yangilangan sanasini ko'rsatish.
6. Keyingi bosqichda GPA, til, fakultet/yo'nalish va portfolio ma'lumotlari uchun ruxsatli profil integratsiyasini aniqlash.

## Testlar

`tests/imkoniyatlar.test.js` service'ning pure funksiyalarini tekshiradi. To'liq HTTP/integration testlar host plugin loader mavjud bo'lgan versiyada qo'shilishi kerak. Test DB va migratsiya runner mavjud bo'lsa, `npm test` bilan ishga tushiring.
