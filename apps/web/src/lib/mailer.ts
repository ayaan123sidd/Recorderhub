import nodemailer from 'nodemailer';
import fs from 'fs';
import path from 'path';

export function ensureEnvLoaded() {
  const candidatePaths = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), 'apps/web/.env'),
    path.resolve(process.cwd(), 'apps/web/.env.local'),
    path.resolve(process.cwd(), '../.env'),
    path.resolve(process.cwd(), '../.env.local'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../../.env.local'),
  ];

  for (const envPath of candidatePaths) {
    try {
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf8');
        content.split('\n').forEach((line) => {
          const trimmed = line.trim();
          if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
            const idx = trimmed.indexOf('=');
            const key = trimmed.substring(0, idx).trim();
            const val = trimmed.substring(idx + 1).trim().replace(/^['"]|['"]$/g, '');
            if (!process.env[key] && val) {
              process.env[key] = val;
            }
          }
        });
      }
    } catch {}
  }
}

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  attachments?: EmailAttachment[];
}

/**
 * SMTP settings. Gmail by default:
 *   SMTP_USER   your Gmail address (e.g. reports@gmail.com or a Google Workspace address)
 *   SMTP_PASS   a Gmail App Password (16 characters), not your normal Gmail password
 *   SMTP_HOST   optional, defaults to smtp.gmail.com
 *   SMTP_PORT   optional, defaults to 465
 *   SMTP_SENDER_NAME  optional, defaults to "RecordHub Reports"
 * Falls back to the old ZOHO_* variables when SMTP_USER/SMTP_PASS are not set.
 */
export function getSmtpConfig() {
  ensureEnvLoaded();
  const useGeneric = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

  if (useGeneric) {
    return {
      provider: 'smtp',
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      user: process.env.SMTP_USER as string,
      pass: (process.env.SMTP_PASS as string).replace(/\s+/g, ''), // App Passwords are often copied with spaces
      senderName: process.env.SMTP_SENDER_NAME || 'RecordHub Reports',
    };
  }

  return {
    provider: 'zoho',
    host: process.env.ZOHO_SMTP_HOST || 'smtppro.zoho.in',
    port: Number(process.env.ZOHO_SMTP_PORT || 465),
    user: process.env.ZOHO_EMAIL || '',
    pass: process.env.ZOHO_PASSWORD || '',
    senderName: process.env.ZOHO_SENDER_NAME || 'RecordHub Reports',
  };
}

export function getTransporter() {
  const { host, port, user, pass } = getSmtpConfig();

  if (!user || !pass) {
    throw new Error('Email is not configured: set SMTP_USER and SMTP_PASS (Gmail App Password) in .env');
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // true for 465, false for 587 (STARTTLS)
    auth: { user, pass },
  });
}

/**
 * Verifies the SMTP connection and login
 */
export async function verifySmtpConnection(): Promise<boolean> {
  const transporter = getTransporter();
  await transporter.verify();
  return true;
}

/**
 * Sends an email using the configured SMTP account
 */
export async function sendMail(options: SendEmailOptions) {
  const transporter = getTransporter();
  const { user, senderName } = getSmtpConfig();

  const mailOptions = {
    from: `"${senderName}" <${user}>`,
    to: Array.isArray(options.to) ? options.to.join(', ') : options.to,
    subject: options.subject,
    text: options.text || '',
    html: options.html,
    attachments: options.attachments?.map((att) => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType,
    })),
  };

  const info = await transporter.sendMail(mailOptions);
  return info;
}
