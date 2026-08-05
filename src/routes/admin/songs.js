const express = require('express');
const prisma = require('../../lib/prisma');
const upload = require('../../middleware/upload');
const router = express.Router();

const songUpload = upload.fields([
  { name: 'coverImage', maxCount: 1 },
  { name: 'audioFile', maxCount: 1 },
]);

// GET /admin/songs - list songs
router.get('/', async (req, res, next) => {
  try {
    const songs = await prisma.song.findMany({ orderBy: { releaseDate: 'desc' } });
    res.render('songs/index', { songs });
  } catch (err) {
    next(err);
  }
});

// POST /admin/songs/add - add a new song
router.post('/add', songUpload, async (req, res, next) => {
  try {
    const { title, releaseDate, audioUrl, spotifyUrl, youtubeUrl, appleMusicUrl, description } = req.body;
    let finalAudioUrl = audioUrl || null;
    let coverImageUrl = null;

    if (req.files) {
      if (req.files.audioFile && req.files.audioFile[0]) {
        finalAudioUrl = `/uploads/${req.files.audioFile[0].filename}`;
      }
      if (req.files.coverImage && req.files.coverImage[0]) {
        coverImageUrl = `/uploads/${req.files.coverImage[0].filename}`;
      }
    }

    await prisma.song.create({
      data: {
        title,
        releaseDate: releaseDate ? new Date(releaseDate) : new Date(),
        audioUrl: finalAudioUrl,
        spotifyUrl: spotifyUrl || null,
        youtubeUrl: youtubeUrl || null,
        appleMusicUrl: appleMusicUrl || null,
        description: description || null,
        coverImageUrl,
      },
    });
    res.redirect('/admin/songs');
  } catch (err) {
    next(err);
  }
});

// POST /admin/songs/:id/edit - update a song
router.post('/:id/edit', songUpload, async (req, res, next) => {
  try {
    const { title, releaseDate, audioUrl, spotifyUrl, youtubeUrl, appleMusicUrl, description } = req.body;
    const data = {
      title,
      releaseDate: releaseDate ? new Date(releaseDate) : new Date(),
      audioUrl: audioUrl || null,
      spotifyUrl: spotifyUrl || null,
      youtubeUrl: youtubeUrl || null,
      appleMusicUrl: appleMusicUrl || null,
      description: description || null,
    };

    if (req.files) {
      if (req.files.audioFile && req.files.audioFile[0]) {
        data.audioUrl = `/uploads/${req.files.audioFile[0].filename}`;
      }
      if (req.files.coverImage && req.files.coverImage[0]) {
        data.coverImageUrl = `/uploads/${req.files.coverImage[0].filename}`;
      }
    }

    await prisma.song.update({
      where: { id: Number(req.params.id) },
      data,
    });
    res.redirect('/admin/songs');
  } catch (err) {
    next(err);
  }
});

// POST /admin/songs/:id/delete - delete a song
router.post('/:id/delete', async (req, res, next) => {
  try {
    await prisma.song.delete({ where: { id: Number(req.params.id) } });
    res.redirect('/admin/songs');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
