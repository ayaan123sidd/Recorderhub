import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { setInvitedUserPassword } from '@/lib/welcome-invitations';

const invalidLink = () => NextResponse.json(
  { message: 'This password setup link is invalid or expired. Ask your administrator for a new welcome email.' },
  { status: 400 },
);

export async function POST(req: Request) {
  try {
    const { id, token, newPassword } = (await req.json().catch(() => null)) || {};
    if (typeof id !== 'string' || !/^[\da-f]{24}$/i.test(id) ||
        typeof token !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(token)) {
      return invalidLink();
    }

    const password = typeof newPassword === 'string' ? newPassword.trim() : '';
    if (password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
      return NextResponse.json({ message: 'Use at least 6 characters and at most 72 UTF-8 bytes.' }, { status: 400 });
    }

    await connectToDatabase();
    if (!await setInvitedUserPassword(id, token, password)) return invalidLink();

    return NextResponse.json({ success: true, message: 'Password set successfully. You can now log in.' });
  } catch (error) {
    console.error('Password setup failed', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ message: 'Could not set your password. Please try again.' }, { status: 500 });
  }
}
