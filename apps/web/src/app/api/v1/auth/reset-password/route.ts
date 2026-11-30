import { NextResponse } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = (body.email || '').trim().toLowerCase();
    const otp = (body.otp || body.code || '').trim();
    const newPassword = (body.newPassword || body.password || '').trim();

    if (!email || !otp || !newPassword) {
      return NextResponse.json(
        { message: 'Email, verification code, and new password are required.' },
        { status: 400 },
      );
    }

    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { message: 'Verification code must be a 6-digit number.' },
        { status: 400 },
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { message: 'New password must be at least 6 characters long.' },
        { status: 400 },
      );
    }

    await connectToDatabase();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');

    const user = await (UserModel as any).findOne({
      email,
      resetPasswordTokenHash: otpHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    }).exec();

    if (!user) {
      return NextResponse.json(
        { message: 'Invalid or expired verification code.' },
        { status: 400 },
      );
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await (UserModel as any).updateOne(
      { _id: user._id },
      {
        $set: { passwordHash },
        $unset: { resetPasswordTokenHash: 1, resetPasswordExpiresAt: 1 },
      },
    );

    return NextResponse.json({
      success: true,
      message: 'Password has been reset successfully. You can now log in.',
    });
  } catch (err: any) {
    console.error('Reset password error:', err);
    return NextResponse.json(
      { message: err.message || 'Error resetting password.' },
      { status: 500 },
    );
  }
}
