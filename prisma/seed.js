require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const slugify = require('slugify');

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL || 'admin@misaula.com';
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const name = process.env.ADMIN_NAME || 'Misa Ula';

  const existing = await prisma.admin.findUnique({ where: { email } });
  if (!existing) {
    const hashed = await bcrypt.hash(password, 10);
    await prisma.admin.create({ data: { name, email, password: hashed } });
    console.log(`Admin account created: ${email}`);
  } else {
    console.log('Admin account already exists, skipping.');
  }

  const eventCount = await prisma.event.count();
  if (eventCount === 0) {
    const event = await prisma.event.create({
      data: {
        title: 'Sunday Worship Encounter',
        slug: slugify('Sunday Worship Encounter', { lower: true }),
        description: 'An evening of worship, ministry, and prayer.',
        location: 'Nairobi Chapel, Nairobi',
        date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        status: 'published',
        ticketTypes: {
          create: [
            { name: 'Regular', price: 500, quantity: 200 },
            { name: 'VIP', price: 1500, quantity: 50 },
          ],
        },
      },
    });
    console.log(`Sample event created: ${event.title}`);
  }

  const productCount = await prisma.product.count();
  if (productCount === 0) {
    await prisma.product.createMany({
      data: [
        { name: 'Nearer Still — EP (Digital)', price: 300, stock: 999, category: 'Music', status: 'active' },
        { name: 'Worship Tee', price: 1800, stock: 40, category: 'Apparel', status: 'active' },
        { name: 'Lyric & Chord Songbook', price: 1200, stock: 25, category: 'Print', status: 'active' },
      ],
    });
    console.log('Sample products created.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
