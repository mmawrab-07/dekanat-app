const router = require('./routes');

module.exports = {
  name: 'imkoniyatlar',
  title: 'Talaba imkoniyatlari',
  router,
  nav: [
    { href: '/imkoniyatlar', label: 'Imkoniyatlar', roles: ['student', 'teacher', 'tyutor', 'xodim', 'dekanat', 'admin'] },
    { href: '/admin/imkoniyatlar', label: 'Imkoniyatlarni boshqarish', roles: ['admin', 'dekanat'] },
  ],
};
