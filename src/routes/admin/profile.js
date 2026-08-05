const express = require('express');
const bcrypt = require('bcryptjs');
const prisma = require('../../lib/prisma');
const upload = require('../../middleware/upload');
const { sendTestEmail } = require('../../lib/mailer');
const router = express.Router();

const profileUpload = upload.fields([
  { name: 'heroImage', maxCount: 1 },
  { name: 'aboutImage', maxCount: 1 },
]);

// GET /admin/profile - profile & communication settings page
router.get('/', async (req, res, next) => {
  try {
    const admin = await prisma.admin.findUnique({ where: { id: req.session.adminId } });
    let siteProfile = await prisma.siteProfile.findUnique({ where: { id: 1 } });
    if (!siteProfile) {
      siteProfile = await prisma.siteProfile.create({
        data: {
          id: 1,
          heroTitle: 'Worship Minister & Recording Artist',
          heroSubtitle: 'Leading hearts in authentic worship and praise',
          bioText: 'Ula Misa is a passionate worship minister based in Nairobi, Kenya.',
          communicationEmail: admin ? admin.email : '',
        },
      });
    }
    res.render('profile/index', { admin, siteProfile, message: null, error: null });
  } catch (err) {
    next(err);
  }
});

// POST /admin/profile - update admin settings, SMTP credentials, bio & images
router.post('/', profileUpload, async (req, res, next) => {
  try {
    const {
      name,
      email,
      communicationEmail,
      currentPassword,
      newPassword,
      heroTitle,
      heroSubtitle,
      bioText,
      spotifyUrl,
      youtubeUrl,
      instagramUrl,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
    } = req.body;

    const adminId = req.session.adminId;
    const admin = await prisma.admin.findUnique({ where: { id: adminId } });
    let siteProfile = await prisma.siteProfile.findUnique({ where: { id: 1 } });

    // Validate email uniqueness if changing email
    if (email && email.trim() !== admin.email) {
      const existing = await prisma.admin.findUnique({ where: { email: email.trim() } });
      if (existing) {
        return res.render('profile/index', {
          admin,
          siteProfile,
          message: null,
          error: 'An account with that email address already exists.',
        });
      }
    }

    const adminUpdateData = {};
    if (name) adminUpdateData.name = name.trim();
    if (email) adminUpdateData.email = email.trim();
    if (communicationEmail !== undefined) adminUpdateData.communicationEmail = communicationEmail.trim();

    if (newPassword && newPassword.trim()) {
      if (!currentPassword) {
        return res.render('profile/index', {
          admin,
          siteProfile,
          message: null,
          error: 'Current password is required to set a new password.',
        });
      }
      const match = await bcrypt.compare(currentPassword, admin.password);
      if (!match) {
        return res.render('profile/index', {
          admin,
          siteProfile,
          message: null,
          error: 'Current password is incorrect.',
        });
      }
      adminUpdateData.password = await bcrypt.hash(newPassword.trim(), 10);
    }

    const updatedAdmin = await prisma.admin.update({
      where: { id: adminId },
      data: adminUpdateData,
    });

    req.session.adminName = updatedAdmin.name;

    const profileData = {
      heroTitle: heroTitle || null,
      heroSubtitle: heroSubtitle || null,
      bioText: bioText || null,
      communicationEmail: communicationEmail ? communicationEmail.trim() : email.trim(),
      spotifyUrl: spotifyUrl || null,
      youtubeUrl: youtubeUrl || null,
      instagramUrl: instagramUrl || null,
      smtpHost: smtpHost ? smtpHost.trim() : null,
      smtpPort: smtpPort ? Number(smtpPort) : 587,
      smtpUser: smtpUser ? smtpUser.trim() : null,
      smtpPass: smtpPass ? smtpPass.trim() : null,
    };

    if (req.files) {
      if (req.files.heroImage && req.files.heroImage[0]) {
        profileData.heroImageUrl = `/uploads/${req.files.heroImage[0].filename}`;
      }
      if (req.files.aboutImage && req.files.aboutImage[0]) {
        profileData.aboutImageUrl = `/uploads/${req.files.aboutImage[0].filename}`;
      }
    }

    const updatedSiteProfile = await prisma.siteProfile.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        ...profileData,
      },
      update: profileData,
    });

    res.render('profile/index', {
      admin: updatedAdmin,
      siteProfile: updatedSiteProfile,
      message: 'Profile, images, and SMTP email settings updated successfully!',
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

// POST /admin/profile/test-email - send a real test email to check SMTP delivery
router.post('/test-email', async (req, res, next) => {
  try {
    const { targetEmail } = req.body;
    const admin = await prisma.admin.findUnique({ where: { id: req.session.adminId } });
    const siteProfile = await prisma.siteProfile.findUnique({ where: { id: 1 } });

    const recipient = targetEmail || (siteProfile ? siteProfile.communicationEmail : null) || admin.email;
    const result = await sendTestEmail(recipient);

    if (result.success) {
      res.render('profile/index', {
        admin,
        siteProfile,
        message: result.etherealUrl
          ? `Test email sent! View live preview here: ${result.etherealUrl}`
          : `✓ ${result.message}`,
        error: null,
      });
    } else {
      res.render('profile/index', {
        admin,
        siteProfile,
        message: null,
        error: `✕ Email Dispatch Failed: ${result.error}`,
      });
    }
  } catch (err) {
    next(err);
  }
});

module.exports = router;
