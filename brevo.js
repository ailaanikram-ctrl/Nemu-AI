'use strict';
/* Nemu × Brevo — e-mel transaksi tanpa library.
   Guna fetch terus ke Brevo API.

   NOTA: API keys telah dialihkan ke environment variables untuk keselamatan.
   Sila buat fail .env berdasarkan .env.example */

// Environment variables - akan dimuat dari .env atau build process
const BREVO_URL = 'https://api.brevo.com/v3';
const API_KEY   = import.meta.env?.VITE_BREVO_API_KEY || '';

const SENDER = {
  name:  import.meta.env?.VITE_BREVO_SENDER_NAME || 'Nemu',
  email: import.meta.env?.VITE_BREVO_SENDER_EMAIL || '',
};

// Validation - pastikan API keys ada sebelum guna
function validateConfig() {
  if (!API_KEY || !SENDER.email) {
    console.warn('[brevo.js] Brevo credentials not configured. Email features disabled.');
    return false;
  }
  return true;
}

async function brevoApi(path, body) {
  if (!validateConfig()) {
    throw new Error('[brevo.js] Brevo not configured. Please set environment variables.');
  }

  const res = await fetch(`${BREVO_URL}${path}`, {
    method: 'POST',
    headers: {
      'api-key': API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.status === 204 ? null : res.json();
}

/**
 * Hantar e-mel transaksi.
 * @param {string} toEmail  - Alamat e-mel penerima
 * @param {string} toName   - Nama penerima (boleh kosong)
 * @param {string} subject  - Tajuk e-mel
 * @param {string} html     - Kandungan HTML
 * @param {string} [text]   - Kandungan teks biasa (pilihan)
 */
export async function sendEmail({ toEmail, toName = '', subject, html, text }) {
  return brevoApi('/smtp/email', {
    sender: SENDER,
    to: [{ email: toEmail, name: toName }],
    subject,
    htmlContent: html,
    ...(text ? { textContent: text } : {}),
  });
}

/**
 * Hantar e-mel semak imbas akaun (OTP / pautan).
 * Guna template ringkas.
 */
export async function sendVerificationEmail(toEmail, link) {
  return sendEmail({
    toEmail,
    subject: 'Sahkan akaun Nemu anda',
    html: `
      <p>Selamat datang ke <strong>Nemu</strong>!</p>
      <p>Klik pautan di bawah untuk mengesahkan akaun anda:</p>
      <p><a href="${link}">${link}</a></p>
      <p>Pautan ini sah selama 24 jam.</p>
    `,
    text: `Selamat datang ke Nemu!\n\nSahkan akaun anda: ${link}`,
  });
}

/**
 * Hantar e-mel tetapan semula kata laluan.
 */
export async function sendPasswordResetEmail(toEmail, link) {
  return sendEmail({
    toEmail,
    subject: 'Tetapkan semula kata laluan Nemu',
    html: `
      <p>Kami menerima permintaan untuk menetapkan semula kata laluan akaun <strong>Nemu</strong> anda.</p>
      <p>Klik pautan di bawah:</p>
      <p><a href="${link}">${link}</a></p>
      <p>Jika anda tidak membuat permintaan ini, abaikan e-mel ini.</p>
    `,
    text: `Tetapkan semula kata laluan Nemu anda: ${link}`,
  });
}

// Export validation function untuk check dari app
export function isConfigured() {
  return validateConfig();
}
