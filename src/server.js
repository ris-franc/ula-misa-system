const app = require('./app');
const prisma = require('./lib/prisma');
const bcrypt = require('bcryptjs');

async function ensureDefaultAdmin() {
  try {
    const adminCount = await prisma.admin.count();
    if (adminCount === 0) {
      const email = process.env.ADMIN_EMAIL || 'admin@misaula.com';
      const rawPassword = process.env.ADMIN_PASSWORD || 'Test1234!';
      const name = process.env.ADMIN_NAME || 'Ula Misa Admin';
      const hashedPassword = await bcrypt.hash(rawPassword, 10);

      await prisma.admin.create({
        data: {
          name,
          email,
          password: hashedPassword,
        },
      });
      console.log(`[Auto-Seed] Initialized default admin account: ${email}`);
    }
  } catch (err) {
    console.error('[Auto-Seed] Error initializing default admin:', err.message);
  }
}

const PORT = process.env.PORT || 3000;

ensureDefaultAdmin().then(() => {
  app.listen(PORT, () => {
    console.log(`Ula Misa system running on port ${PORT}`);
    console.log(`Admin panel: http://localhost:${PORT}/admin`);
  });
});
