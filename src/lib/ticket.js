const { v4: uuidv4 } = require('uuid');
const QRCode = require('qrcode');

/** Short, human-typeable ticket code, e.g. MU-7F3K9A2Q */
function generateTicketCode() {
  const raw = uuidv4().replace(/-/g, '').toUpperCase().slice(0, 8);
  return `MU-${raw}`;
}

/** Returns a base64 PNG data URL for the given ticket code, for display or printing. */
async function generateQrDataUrl(code) {
  return QRCode.toDataURL(code, { margin: 1, width: 320 });
}

module.exports = { generateTicketCode, generateQrDataUrl };
