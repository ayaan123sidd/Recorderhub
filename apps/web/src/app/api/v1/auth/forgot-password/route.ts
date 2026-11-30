import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { sendMail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = (body.email || '').trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      return NextResponse.json(
        { message: 'Please enter a valid email address.' },
        { status: 400 },
      );
    }

    await connectToDatabase();
    const user = await (UserModel as any).findOne({ email }).exec();

    if (!user) {
      return NextResponse.json(
        { message: 'No account found with this email address.' },
        { status: 404 },
      );
    }

    if (user.isActive === false || user.isGuest === true || String(user.role || '').toUpperCase() === 'GUEST') {
      return NextResponse.json(
        { message: 'This account is deactivated or marked as Guest. Please contact your administrator.' },
        { status: 403 },
      );
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await (UserModel as any).updateOne(
      { _id: user._id },
      {
        $set: {
          resetPasswordTokenHash: otpHash,
          resetPasswordExpiresAt: expiresAt,
        },
      },
    );

    const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || email;

    await sendMail({
      to: email,
      subject: 'RecordHub — Password Reset Code',
      text: `Hi ${displayName},\n\nYour RecordHub password reset code is: ${otp}\n\nThis code expires in 15 minutes. If you did not request a password reset, please ignore this email.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="margin: 0 0 12px; color: #0f172a;">Password Reset Request</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.5;">
            Hi ${displayName},<br/>
            Use the verification code below to reset your RecordHub password:
          </p>
          <div style="margin: 20px 0; padding: 14px; background: #f1f5f9; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #4f46e5;">
            ${otp}
          </div>
          <p style="color: #64748b; font-size: 12px;">
            This code expires in <strong>15 minutes</strong>. If you didn't request this, you can safely ignore this email.
          </p>
        </div>
      `,
    });

    return NextResponse.json({
      success: true,
      message: 'A 6-digit reset code has been sent to your email.',
    });
  } catch (err: any) {
    console.error('Forgot password error:', err);
    return NextResponse.json(
      { message: err.message || 'Unable to send reset email. Please check SMTP configuration.' },
      { status: 500 },
    );
  }
}
