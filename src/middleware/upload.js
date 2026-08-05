const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');

const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

let isCloudinaryConfigured = false;

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;

let rawUrl = process.env.CLOUDINARY_URL
  ? process.env.CLOUDINARY_URL.replace(/^"?CLOUDINARY_URL=/, '').replace(/^"/, '').replace(/"$/, '').trim()
  : null;

if (cloudName && apiKey && apiSecret) {
  cloudinary.config({
    cloud_name: cloudName.trim(),
    api_key: apiKey.trim(),
    api_secret: apiSecret.trim(),
    secure: true,
  });
  isCloudinaryConfigured = true;
} else if (rawUrl && rawUrl.startsWith('cloudinary://')) {
  try {
    const parsed = new URL(rawUrl);
    cloudinary.config({
      cloud_name: parsed.hostname,
      api_key: parsed.username,
      api_secret: parsed.password,
      secure: true,
    });
    isCloudinaryConfigured = true;
  } catch (e) {
    console.error('Cloudinary URL parse error:', e);
  }
}

const localStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const name = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, name);
  },
});

const cloudinaryStorage = isCloudinaryConfigured
  ? new CloudinaryStorage({
      cloudinary: cloudinary,
      params: async (req, file) => {
        const ext = path.extname(file.originalname).toLowerCase().replace('.', '');
        const audioExts = ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'];
        const isAudio = audioExts.some((e) => file.originalname.toLowerCase().endsWith(e));
        return {
          folder: 'misa-ula-uploads',
          resource_type: isAudio ? 'video' : 'auto',
          format: ext || undefined,
          public_id: `${Date.now()}-${Math.round(Math.random() * 1e9)}`,
        };
      },
    })
  : null;

const storage = isCloudinaryConfigured ? cloudinaryStorage : localStorage;

const fileFilter = (req, file, cb) => {
  const allowed = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) return cb(null, true);
  cb(new Error('Allowed file types: images (png, jpg, webp) and audio (mp3, wav, m4a, ogg)'));
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 50 * 1024 * 1024 } });

function getFileUrl(file) {
  if (!file) return null;
  if (file.path && (file.path.startsWith('http://') || file.path.startsWith('https://'))) {
    return file.path;
  }
  if (file.secure_url) {
    return file.secure_url;
  }
  return `/uploads/${file.filename}`;
}

upload.getFileUrl = getFileUrl;

module.exports = upload;

