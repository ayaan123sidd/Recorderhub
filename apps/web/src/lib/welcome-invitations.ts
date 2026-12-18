import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Types } from 'mongoose';
import { UserModel } from '@/lib/models';
import { sendSesEmail } from '@/lib/ses-email';

const INVITATION_MINUTES = 30;
const RESEND_COOLDOWN_MS = 60_000;
const loginEnabled = { isActive: { $ne: false }, isGuest: { $ne: true }, role: { $not: /^GUEST$/i } };

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function newWelcomeInvitation(passwordHash: string, role: string) {
  if (role.toUpperCase() === 'GUEST') return { pending: false };
  return { pending: true, passwordFingerprint: sha256(passwordHash) };
}

let emailIndex: Promise<string> | undefined;

export function ensureProvisionedEmailIndex() {
  // Existing user records may predate email normalization. Enforce uniqueness on new records.
  emailIndex ??= UserModel.collection.createIndex(
    { email: 1 },
    {
      name: 'unique_web_provisioned_email',
      unique: true,
      collation: { locale: 'en', strength: 2 },
      partialFilterExpression: { welcomeInvitation: { $exists: true } },
    },
  ).catch((error) => {
    emailIndex = undefined;
    throw error;
  });
  return emailIndex;
}

interface InvitationAccount {
  _id: Types.ObjectId;
  email: string;
  firstName: string;
  lastName?: string;
  passwordHash: string;
  welcomeInvitation?: { pending: boolean; passwordFingerprint?: string; tokenHash?: string };
}

export type WelcomeEmailStatus = 'sent' | 'failed' | 'cooldown' | 'unavailable';

function invitationTokenHash(token: string, user: InvitationAccount) {
  // A link issued before an email or password change must no longer authorize setup.
  return sha256(JSON.stringify([token, user.email, user.passwordHash]));
}

function appLoginUrl() {
  let url: URL;
  try {
    url = new URL(process.env.FRONTEND_URL || '');
  } catch {
    throw new Error('FRONTEND_URL must be a valid application URL');
  }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!localHttp && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error('FRONTEND_URL must use HTTPS outside localhost');
  }
  return new URL('/', url);
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

async function sendWelcomeEmail(user: InvitationAccount, token: string) {
  const loginUrl = appLoginUrl();
  const setupUrl = new URL('/set-password', loginUrl);
  setupUrl.hash = new URLSearchParams({ id: user._id.toString(), token }).toString();
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');

  await sendSesEmail({
    to: user.email,
    subject: 'Welcome! Your account has been created.',
    text: [
      `Hello ${name},`,
      'Welcome to RecordHub! Your account has been successfully created by the administrator.',
      `Email: ${user.email}`,
      `Set up your password to start using your account: ${setupUrl}`,
      `This password setup link expires in ${INVITATION_MINUTES} minutes.`,
      `RecordHub login: ${loginUrl}`,
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;">
          <tr><td style="padding:28px;font-size:16px;line-height:1.6;">
            <h1 style="font-size:26px;line-height:1.2;margin:0 0 20px;">Welcome to RecordHub!</h1>
            <p>Hello ${escapeHtml(name)},</p>
            <p>Your account has been successfully created by the administrator.</p>
            <p style="overflow-wrap:anywhere;"><strong>Email:</strong> ${escapeHtml(user.email)}</p>
            <p>Please use the button below to set your password and activate your account.</p>
            <p style="margin:24px 0;">
              <a href="${escapeHtml(setupUrl.href)}" style="display:inline-block;padding:12px 20px;background:#242938;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">Set Your Password</a>
            </p>
            <p style="font-size:14px;color:#475569;">This password setup link expires in ${INVITATION_MINUTES} minutes.</p>
            <p style="margin-bottom:0;"><a href="${escapeHtml(loginUrl.href)}" style="color:#9f1239;">Go to RecordHub login</a></p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  });
}

export async function sendWelcomeInvitation(user: InvitationAccount): Promise<WelcomeEmailStatus> {
  const invitation = user.welcomeInvitation;
  if (!invitation?.pending) return 'unavailable';

  try {
    if (!user.passwordHash || invitation.passwordFingerprint !== sha256(user.passwordHash)) {
      await UserModel.updateOne(
        { _id: user._id, passwordHash: user.passwordHash, 'welcomeInvitation.pending': true },
        { $set: { welcomeInvitation: { pending: false } } },
        { timestamps: false },
      );
      return 'unavailable';
    }

    const now = Date.now();
    const token = randomBytes(32).toString('base64url');
    const result = await UserModel.updateOne(
      {
        _id: user._id,
        email: user.email,
        passwordHash: user.passwordHash,
        ...loginEnabled,
        'welcomeInvitation.pending': true,
        $or: [
          { 'welcomeInvitation.resendAvailableAt': null },
          { 'welcomeInvitation.resendAvailableAt': { $lte: new Date(now) } },
        ],
      },
      {
        $set: {
          'welcomeInvitation.tokenHash': invitationTokenHash(token, user),
          'welcomeInvitation.expiresAt': new Date(now + INVITATION_MINUTES * 60_000),
          'welcomeInvitation.resendAvailableAt': new Date(now + RESEND_COOLDOWN_MS),
        },
      },
      { timestamps: false },
    );
    if (result.matchedCount === 0) return 'cooldown';

    await sendWelcomeEmail(user, token);
    return 'sent';
  } catch (error) {
    console.error('Welcome email attempt failed', error instanceof Error ? error.name : 'UnknownError');
    return 'failed';
  }
}

export async function setInvitedUserPassword(id: string, token: string, password: string): Promise<boolean> {
  const activeInvitation = {
    _id: id,
    ...loginEnabled,
    'welcomeInvitation.pending': true,
    'welcomeInvitation.expiresAt': { $gt: new Date() },
  };
  const user: InvitationAccount | null = await UserModel.findOne(activeInvitation)
    .select('email passwordHash +welcomeInvitation').lean().exec();
  if (!user?.welcomeInvitation?.tokenHash) return false;

  const tokenHash = invitationTokenHash(token, user);
  if (user.welcomeInvitation.tokenHash !== tokenHash) return false;

  const passwordHash = await bcrypt.hash(password, await bcrypt.genSalt(10));
  const result = await UserModel.updateOne(
    {
      ...activeInvitation,
      email: user.email,
      passwordHash: user.passwordHash,
      'welcomeInvitation.tokenHash': tokenHash,
      'welcomeInvitation.expiresAt': { $gt: new Date() },
    },
    {
      $set: { passwordHash, welcomeInvitation: { pending: false } },
      $unset: { resetPasswordTokenHash: 1, resetPasswordExpiresAt: 1 },
    },
  );
  return result.modifiedCount === 1;
}
