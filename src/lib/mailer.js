const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { generateQrDataUrl } = require('./ticket');
const prisma = require('./prisma');

let etherealTransporter = null;

function sendViaBrevoApi({ from, to, subject, html, attachments }, apiKey) {
  return new Promise((resolve, reject) => {
    let senderName = 'Ula Misa';
    let senderEmail = 'hello@misaula.com';
    const match = from ? from.match(/"?([^"<]+)"?\s*<([^>]+)>/) : null;
    if (match) {
      senderName = match[1];
      senderEmail = match[2];
    } else if (from) {
      senderEmail = from.trim();
    }

    const payload = {
      sender: { name: senderName, email: senderEmail },
      to: [{ email: to.trim() }],
      subject: subject,
      htmlContent: html || '<p>No content</p>',
    };

    if (attachments && attachments.length > 0) {
      payload.attachment = attachments.map(att => ({
        name: att.filename,
        content: att.content ? att.content.toString('base64') : '',
      }));
    }

    const reqData = JSON.stringify(payload);

    const req = https.request('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'api-key': apiKey.trim(),
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(reqData),
      },
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ messageId: body });
        } else {
          try {
            const errObj = JSON.parse(body);
            if (errObj.message && errObj.message.includes('sender you used')) {
              reject(new Error(`Brevo Sender Error: "${senderEmail}" is not a verified sender in your Brevo account. Please add and verify "${senderEmail}" at https://app.brevo.com/senders`));
              return;
            }
            reject(new Error(`Brevo API Error (${res.statusCode}): ${errObj.message || body}`));
          } catch (e) {
            reject(new Error(`Brevo API Error (${res.statusCode}): ${body}`));
          }
        }
      });
    });

    req.on('error', err => reject(err));
    req.write(reqData);
    req.end();
  });
}

async function getTransporter() {
  try {
    // 1. Check SiteProfile in Database for user-configured SMTP settings
    const siteProfile = await prisma.siteProfile.findUnique({ where: { id: 1 } });
    if (siteProfile && siteProfile.smtpPass && siteProfile.smtpPass.trim().startsWith('xkeysib-')) {
      const apiKey = siteProfile.smtpPass.trim();
      return {
        transporter: {
          sendMail: (opts) => sendViaBrevoApi(opts, apiKey),
        },
        mode: 'brevo-api',
        info: 'Brevo API (HTTPS Engine)',
      };
    }

    if (siteProfile && siteProfile.smtpHost && siteProfile.smtpUser && siteProfile.smtpPass) {
      const port = siteProfile.smtpPort || 587;
      return {
        transporter: nodemailer.createTransport({
          host: siteProfile.smtpHost.trim(),
          port: Number(port),
          secure: Number(port) === 465,
          auth: {
            user: siteProfile.smtpUser.trim(),
            pass: siteProfile.smtpPass.trim(),
          },
          tls: { rejectUnauthorized: false },
        }),
        mode: 'real',
        info: `SMTP (${siteProfile.smtpHost.trim()}:${port})`,
      };
    }

    // 2. Check .env environment variables
    const pass = process.env.SMTP_PASS;
    if (pass && pass.trim().startsWith('xkeysib-')) {
      return {
        transporter: {
          sendMail: (opts) => sendViaBrevoApi(opts, pass.trim()),
        },
        mode: 'brevo-api',
        info: 'Brevo API (HTTPS Engine)',
      };
    }

    const host = process.env.SMTP_HOST;
    const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587;
    const user = process.env.SMTP_USER;

    if (host && user && pass) {
      return {
        transporter: nodemailer.createTransport({
          host: host.trim(),
          port,
          secure: port === 465,
          auth: { user: user.trim(), pass: pass.trim() },
          tls: { rejectUnauthorized: false },
        }),
        mode: 'real',
        info: `SMTP (${host.trim()}:${port})`,
      };
    }
  } catch (err) {
    console.error('Error determining SMTP configuration:', err.message);
  }

  // 3. Fallback: Create Ethereal / Local File Log Transporter
  if (!etherealTransporter) {
    try {
      const testAccount = await nodemailer.createTestAccount();
      etherealTransporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
      console.log(`[Mailer] Created Ethereal test mail account: ${testAccount.user}`);
    } catch (err) {
      console.warn('[Mailer] Could not connect to Ethereal, falling back to local HTML logger:', err.message);
    }
  }

  return {
    transporter: etherealTransporter || {
      sendMail: async (mailOptions) => {
        console.log('=== EMAIL SENT (DEV LOCAL FALLBACK) ===');
        console.log(`To: ${mailOptions.to}`);
        console.log(`Subject: ${mailOptions.subject}`);
        return { messageId: `dev-msg-${Date.now()}` };
      },
    },
    mode: 'ethereal',
    info: etherealTransporter ? 'Ethereal Live Preview Inbox' : 'Local File Previews',
  };
}

async function getSenderEmail() {
  try {
    const siteProfile = await prisma.siteProfile.findUnique({ where: { id: 1 } });
    if (siteProfile && siteProfile.communicationEmail) {
      return {
        from: `"Ula Misa" <${siteProfile.communicationEmail}>`,
        replyTo: siteProfile.communicationEmail,
      };
    }
    const admin = await prisma.admin.findFirst();
    if (admin && admin.communicationEmail) {
      return {
        from: `"Ula Misa" <${admin.communicationEmail}>`,
        replyTo: admin.communicationEmail,
      };
    }
    if (admin && admin.email) {
      return {
        from: `"Ula Misa" <${admin.email}>`,
        replyTo: admin.email,
      };
    }
  } catch (err) {
    console.error('Error fetching communication email for mailer:', err.message);
  }
  const fallback = process.env.EMAIL_FROM || '"Ula Misa" <no-reply@misaula.com>';
  return { from: fallback, replyTo: fallback };
}

function saveLocalEmailPreview(mailOptions) {
  try {
    const previewDir = path.join(__dirname, '../public/uploads/email_previews');
    if (!fs.existsSync(previewDir)) {
      fs.mkdirSync(previewDir, { recursive: true });
    }
    const fileName = `email_${Date.now()}_${Math.random().toString(36).substring(7)}.html`;
    fs.writeFileSync(path.join(previewDir, fileName), mailOptions.html || mailOptions.text || '');
    return `/uploads/email_previews/${fileName}`;
  } catch (err) {
    console.error('Failed to save local email preview file:', err.message);
    return null;
  }
}

/**
 * Send Ticket Receipt & E-Tickets over email
 */
async function sendTicketEmail(order) {
  if (!order || !order.buyerEmail) {
    console.log(`No buyer email provided for order #${order ? order.id : 'unknown'}. Skipping email dispatch.`);
    return { success: false, reason: 'No buyer email address provided.' };
  }

  const { from: fromEmail, replyTo: replyToEmail } = await getSenderEmail();
  const eventTitle = order.event ? order.event.title : 'Ula Misa Worship Event';
  const eventDate = order.event ? new Date(order.event.date).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' }) : 'TBA';
  const location = order.event ? order.event.location : 'Nairobi, Kenya';
  const ticketTypeName = order.ticketType ? order.ticketType.name : 'Standard Ticket';
  const baseUrl = process.env.BASE_URL || 'http://localhost:3000';

  const tickets = order.tickets || [];

  // Generate QR code attachments & HTML representation for tickets
  const attachments = [];
  let ticketListHtml = '';

  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    try {
      const dataUrl = await generateQrDataUrl(t.code);
      const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
      const cid = `qrcode_${t.code}`;

      attachments.push({
        filename: `ticket-${t.code}.png`,
        content: Buffer.from(base64Data, 'base64'),
        cid: cid,
      });

      ticketListHtml += `
        <div style="background: #1c1c24; border: 1px solid rgba(212,169,79,0.35); border-radius: 8px; padding: 20px; margin-bottom: 20px; color: #f8f6f0;">
          <div style="font-size: 11px; text-transform: uppercase; color: #d4a94f; letter-spacing: 1.5px; font-weight: bold;">Official E-Ticket #${i + 1} of ${tickets.length}</div>
          <div style="font-size: 26px; font-weight: bold; font-family: monospace; letter-spacing: 3px; color: #ffffff; margin: 10px 0;">${t.code}</div>
          <div style="margin: 16px 0; text-align: center;">
            <img src="cid:${cid}" alt="QR Code ${t.code}" style="width: 170px; height: 170px; border-radius: 6px; background: white; padding: 10px;" />
          </div>
          <div style="font-size: 12px; color: #a09f98; text-align: center;">Present this code or QR at the entrance for check-in</div>
        </div>
      `;
    } catch (err) {
      console.error(`Error generating QR code for ticket ${t.code}:`, err);
      ticketListHtml += `
        <div style="background: #1c1c24; border: 1px solid rgba(212,169,79,0.35); border-radius: 8px; padding: 16px; margin-bottom: 16px; color: #f8f6f0;">
          <div style="font-size: 22px; font-weight: bold; color: #ffffff;">Code: ${t.code}</div>
        </div>
      `;
    }
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Your VIP E-Tickets — ${eventTitle}</title>
    </head>
    <body style="background-color: #0a0a0c; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #f8f6f0; margin: 0; padding: 24px 10px;">
      <div style="max-width: 600px; margin: 0 auto; background: #141418; border: 1px solid rgba(212,169,79,0.35); border-radius: 12px; overflow: hidden; padding: 36px 28px;">
        <div style="text-align: center; border-bottom: 1px solid rgba(212,169,79,0.25); padding-bottom: 24px; margin-bottom: 28px;">
          <h1 style="color: #f8f6f0; margin: 0; font-size: 32px; letter-spacing: 0.5px;">Ula <span style="color:#d4a94f;">Misa</span></h1>
          <p style="color: #e9cd8f; margin-top: 6px; font-size: 13px; font-weight: bold; letter-spacing: 1.5px; text-transform: uppercase;">Official Event Entry Pass & E-Ticket</p>
        </div>

        <p style="font-size: 16px; margin-bottom: 12px;">Hello <strong>${order.buyerName}</strong>,</p>
        <p style="font-size: 15px; color: #cccccc; line-height: 1.6; margin-bottom: 24px;">
          Thank you for registering! Your payment for <strong>${eventTitle}</strong> has been confirmed. Below are your event details and official entry e-tickets.
        </p>

        <div style="background: #1c1c24; padding: 20px; border-radius: 8px; border-left: 4px solid #d4a94f; margin-bottom: 28px; font-size: 14px; line-height: 1.7;">
          <p style="margin: 4px 0;"><strong>Event:</strong> <span style="color:#e9cd8f;">${eventTitle}</span></p>
          <p style="margin: 4px 0;"><strong>Date & Time:</strong> ${eventDate}</p>
          <p style="margin: 4px 0;"><strong>Venue:</strong> ${location}</p>
          <p style="margin: 4px 0;"><strong>Ticket Tier:</strong> ${ticketTypeName} (x${order.ticketQty || tickets.length})</p>
          <p style="margin: 4px 0;"><strong>Total Paid:</strong> KSh ${order.amount ? order.amount.toLocaleString() : '0'}</p>
          ${order.mpesaReceipt ? `<p style="margin: 4px 0;"><strong>M-Pesa Receipt:</strong> ${order.mpesaReceipt}</p>` : ''}
        </div>

        <h3 style="color: #e9cd8f; border-bottom: 1px solid #333; padding-bottom: 10px; margin-bottom: 20px; font-size: 18px;">Your Entry E-Tickets</h3>
        ${ticketListHtml}

        <div style="text-align: center; margin: 28px 0;">
          <a href="${baseUrl}/orders/${order.id}/ticket" target="_blank" style="background: linear-gradient(135deg, #d4a94f, #e9cd8f); color: #0c0c0e; font-weight: bold; text-decoration: none; padding: 14px 28px; border-radius: 6px; display: inline-block; font-size: 15px;">Save / Print Printable PDF E-Tickets</a>
        </div>

        <div style="border-top: 1px solid rgba(255,255,255,0.08); margin-top: 36px; padding-top: 24px; text-align: center; font-size: 12px; color: #888888; line-height: 1.6;">
          If you have any questions, simply reply to this email.<br>
          © Ula Misa Worship Ministry &middot; Nairobi, Kenya
        </div>
      </div>
    </body>
    </html>
  `;

  const mailOptions = {
    from: fromEmail,
    replyTo: replyToEmail,
    to: order.buyerEmail,
    subject: `Your VIP E-Tickets for ${eventTitle} — Order #${order.id}`,
    html,
    attachments,
  };

  const localPreview = saveLocalEmailPreview(mailOptions);
  const { transporter, mode, info } = await getTransporter();

  try {
    const infoRes = await transporter.sendMail(mailOptions);
    let etherealUrl = null;
    if (nodemailer.getTestMessageUrl) {
      etherealUrl = nodemailer.getTestMessageUrl(infoRes);
    }
    console.log(`[Mailer] E-Ticket email dispatched to ${order.buyerEmail} via ${info}.`);
    if (etherealUrl) console.log(`[Mailer] Ethereal live preview URL: ${etherealUrl}`);

    return {
      success: true,
      mode,
      info,
      etherealUrl,
      localPreview,
    };
  } catch (err) {
    console.error(`[Mailer] Failed to send ticket email to ${order.buyerEmail}:`, err.message);
    return {
      success: false,
      error: err.message,
      localPreview,
    };
  }
}

/**
 * Send Merch Purchase Receipt over email
 */
async function sendMerchEmail(order) {
  if (!order || !order.buyerEmail) {
    console.log(`No buyer email provided for order #${order ? order.id : 'unknown'}. Skipping email dispatch.`);
    return { success: false, reason: 'No buyer email address provided.' };
  }

  const { from: fromEmail, replyTo: replyToEmail } = await getSenderEmail();
  const items = order.orderItems || [];
  const baseUrl = process.env.BASE_URL || 'http://localhost:3000';

  let itemsHtml = items.map(item => {
    const opts = [item.selectedColor ? `Color: ${item.selectedColor}` : '', item.selectedSize ? `Size: ${item.selectedSize}` : ''].filter(Boolean).join(' | ');
    return `
    <tr>
      <td style="padding: 14px 12px; border-bottom: 1px solid #2a2a34;">
        <strong style="color:#ffffff;">${item.product ? item.product.name : 'Shop Item'}</strong>
        ${opts ? `<br><small style="color: #e9cd8f;">${opts}</small>` : ''}
      </td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #2a2a34; text-align: center;">${item.quantity}</td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #2a2a34; text-align: right;">KSh ${item.price.toLocaleString()}</td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #2a2a34; text-align: right; font-weight: bold; color: #f8f6f0;">KSh ${(item.price * item.quantity).toLocaleString()}</td>
    </tr>
  `;
  }).join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><title>Official Receipt — Ula Misa</title></head>
    <body style="background-color: #0a0a0c; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #f8f6f0; margin: 0; padding: 24px 10px;">
      <div style="max-width: 600px; margin: 0 auto; background: #141418; border: 1px solid rgba(212,169,79,0.35); border-radius: 12px; overflow: hidden; padding: 36px 28px;">
        <div style="text-align: center; border-bottom: 1px solid rgba(212,169,79,0.25); padding-bottom: 24px; margin-bottom: 28px;">
          <h1 style="color: #f8f6f0; margin: 0; font-size: 32px; letter-spacing: 0.5px;">Ula <span style="color:#d4a94f;">Misa</span></h1>
          <p style="color: #e9cd8f; margin-top: 6px; font-size: 13px; font-weight: bold; letter-spacing: 1.5px; text-transform: uppercase;">Official Purchase Receipt</p>
        </div>

        <p style="font-size: 16px; margin-bottom: 12px;">Hello <strong>${order.buyerName}</strong>,</p>
        <p style="font-size: 15px; color: #cccccc; line-height: 1.6; margin-bottom: 24px;">Thank you for supporting Ula Misa! Your order payment has been confirmed.</p>

        <div style="background: #1c1c24; padding: 20px; border-radius: 8px; border-left: 4px solid #d4a94f; margin-bottom: 28px; font-size: 14px; line-height: 1.7;">
          <p style="margin: 4px 0;"><strong>Order ID:</strong> #${order.id}</p>
          <p style="margin: 4px 0;"><strong>Buyer Phone:</strong> ${order.buyerPhone}</p>
          ${order.mpesaReceipt ? `<p style="margin: 4px 0;"><strong>M-Pesa Receipt:</strong> ${order.mpesaReceipt}</p>` : ''}
          <p style="margin: 4px 0;"><strong>Status:</strong> <span style="color:#2ecc71;">✓ Payment Confirmed</span></p>
        </div>

        <table style="width: 100%; border-collapse: collapse; margin: 24px 0; color: #f8f6f0; font-size: 14px;">
          <thead>
            <tr style="background: #1c1c24; color: #e9cd8f;">
              <th style="padding: 12px; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Item</th>
              <th style="padding: 12px; text-align: center; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Qty</th>
              <th style="padding: 12px; text-align: right; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Price</th>
              <th style="padding: 12px; text-align: right; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="3" style="padding: 16px 12px; text-align: right; font-weight: bold; border-top: 2px solid #d4a94f; font-size: 15px;">Total Paid:</td>
              <td style="padding: 16px 12px; text-align: right; font-weight: bold; color: #e9cd8f; border-top: 2px solid #d4a94f; font-size: 18px;">KSh ${order.amount ? order.amount.toLocaleString() : '0'}</td>
            </tr>
          </tfoot>
        </table>

        <div style="text-align: center; margin: 28px 0;">
          <a href="${baseUrl}/orders/${order.id}/receipt" target="_blank" style="background: linear-gradient(135deg, #d4a94f, #e9cd8f); color: #0c0c0e; font-weight: bold; text-decoration: none; padding: 14px 28px; border-radius: 6px; display: inline-block; font-size: 15px;">Save / Print Printable PDF Receipt</a>
        </div>

        <div style="border-top: 1px solid rgba(255,255,255,0.08); margin-top: 36px; padding-top: 24px; text-align: center; font-size: 12px; color: #888888; line-height: 1.6;">
          Thank you for your order! We will process and arrange fulfillment shortly.<br>
          © Ula Misa Worship Ministry &middot; Nairobi, Kenya
        </div>
      </div>
    </body>
    </html>
  `;

  const mailOptions = {
    from: fromEmail,
    replyTo: replyToEmail,
    to: order.buyerEmail,
    subject: `Receipt for Ula Misa Merch Purchase — Order #${order.id}`,
    html,
  };

  const localPreview = saveLocalEmailPreview(mailOptions);
  const { transporter, mode, info } = await getTransporter();

  try {
    const infoRes = await transporter.sendMail(mailOptions);
    let etherealUrl = null;
    if (nodemailer.getTestMessageUrl) {
      etherealUrl = nodemailer.getTestMessageUrl(infoRes);
    }
    console.log(`[Mailer] Receipt email dispatched to ${order.buyerEmail} via ${info}.`);
    if (etherealUrl) console.log(`[Mailer] Ethereal live preview URL: ${etherealUrl}`);

    return {
      success: true,
      mode,
      info,
      etherealUrl,
      localPreview,
    };
  } catch (err) {
    console.error(`[Mailer] Failed to send merch email to ${order.buyerEmail}:`, err.message);
    return {
      success: false,
      error: err.message,
      localPreview,
    };
  }
}

/**
 * Send Test Diagnostic Email to verify SMTP configuration
 */
async function sendTestEmail(targetEmail) {
  if (!targetEmail) {
    return { success: false, error: 'Target email address is required.' };
  }

  const { from: fromEmail } = await getSenderEmail();
  const { transporter, mode, info } = await getTransporter();

  const mailOptions = {
    from: fromEmail,
    to: targetEmail,
    subject: '🧪 Diagnostic Test Email — Ula Misa System',
    html: `
      <div style="background:#0a0a0c; color:#f8f6f0; font-family:sans-serif; padding:30px; border-radius:8px;">
        <h2 style="color:#d4a94f;">Ula Misa Email Configuration Test</h2>
        <p>If you are receiving this message, your email dispatch pipeline is <strong>100% operational!</strong></p>
        <hr style="border-color:#333; margin:20px 0;">
        <p><strong>Transport Mode:</strong> ${info}</p>
        <p><strong>Sent To:</strong> ${targetEmail}</p>
        <p><strong>Timestamp:</strong> ${new Date().toLocaleString()}</p>
      </div>
    `,
  };

  try {
    const infoRes = await transporter.sendMail(mailOptions);
    let etherealUrl = null;
    if (nodemailer.getTestMessageUrl) {
      etherealUrl = nodemailer.getTestMessageUrl(infoRes);
    }
    return {
      success: true,
      mode,
      info,
      etherealUrl,
      message: `Test email successfully dispatched to ${targetEmail} via ${info}.`,
    };
  } catch (err) {
    console.error(`[Mailer] Test email error:`, err.message);
    return {
      success: false,
      error: err.message,
      info,
    };
  }
}

module.exports = { sendTicketEmail, sendMerchEmail, sendTestEmail, getTransporter };
