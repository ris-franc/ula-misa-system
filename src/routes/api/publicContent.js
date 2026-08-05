const express = require('express');
const prisma = require('../../lib/prisma');
const router = express.Router();

// GET /api/public/content - Fetch public songs, gallery photos, and site profile bio
router.get('/content', async (req, res, next) => {
  try {
    const songs = await prisma.song.findMany({
      orderBy: { releaseDate: 'desc' },
    });

    const gallery = await prisma.galleryItem.findMany({
      orderBy: { createdAt: 'desc' },
    });

    let profile = await prisma.siteProfile.findUnique({ where: { id: 1 } });
    if (!profile) {
      const admin = await prisma.admin.findFirst();
      profile = {
        heroTitle: 'Worship Minister & Recording Artist',
        heroSubtitle: 'Leading hearts in authentic worship and praise',
        bioText: 'Ula Misa is a passionate worship minister based in Nairobi, Kenya.',
        communicationEmail: admin ? admin.email : 'contact@misaula.com',
      };
    }

    res.json({
      songs,
      gallery,
      profile,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
