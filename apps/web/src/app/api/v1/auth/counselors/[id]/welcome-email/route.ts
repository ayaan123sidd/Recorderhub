import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { requireAdmin } from '@/lib/require-session';
import { sendWelcomeInvitation } from '@/lib/welcome-invitations';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!mongoose.isObjectIdOrHexString(params.id)) {
    return NextResponse.json({ message: 'Invalid user ID.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const user = await UserModel.findById(params.id).select('+welcomeInvitation').lean().exec();
    if (!user) return NextResponse.json({ message: 'User not found.' }, { status: 404 });
    if (user.isActive === false || user.isGuest === true || user.role?.toUpperCase() === 'GUEST') {
      return NextResponse.json({ message: 'Only active users can receive a welcome email.' }, { status: 409 });
    }

    const status = await sendWelcomeInvitation(user);
    if (status === 'sent') {
      return NextResponse.json({ success: true, message: 'Welcome email sent.' });
    }
    if (status === 'cooldown') {
      return NextResponse.json(
        { message: 'Please wait a minute between welcome email attempts.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }
    if (status === 'unavailable') {
      return NextResponse.json({ message: 'This user has no pending password setup invitation.' }, { status: 409 });
    }
    return NextResponse.json({ message: 'The welcome email could not be sent. You can try again in one minute.' }, { status: 502 });
  } catch (error) {
    console.error('Welcome email resend failed', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ message: 'Could not resend the welcome email.' }, { status: 500 });
  }
}
