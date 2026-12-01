import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models';
import { cacheDel } from '@/lib/cache';
import { COUNSELORS_CACHE_KEY } from '@/lib/cache-service';
import bcrypt from 'bcryptjs';
import { requireAdmin } from '@/lib/require-session';

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json();
    const { email, firstName, lastName, role, pass } = body;
    const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : undefined;

    if (!email || !firstName) {
      return NextResponse.json({ message: 'Email and First Name are required' }, { status: 400 });
    }

    const rawPass = pass || 'Academically@01';
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(rawPass, salt);

    const existing = await (UserModel as any).findOne({ email: email.toLowerCase() });

    if (existing) {
      const updatedUser = await (UserModel as any).findByIdAndUpdate(
        existing._id,
        {
          $set: {
            firstName,
            lastName: lastName || '',
            role: role || 'COUNSELOR',
            passwordHash,
            isActive: true,
            ...(phoneNumber !== undefined ? { phoneNumber } : {}),
          },
        },
        { new: true },
      ).select('-passwordHash');

      return NextResponse.json(updatedUser);
    }

    const newUser = await (UserModel as any).create({
      email: email.toLowerCase(),
      firstName,
      lastName: lastName || '',
      role: role || 'COUNSELOR',
      passwordHash,
      phoneNumber: phoneNumber ?? '',
    });

    await cacheDel(COUNSELORS_CACHE_KEY).catch(() => {});
    return NextResponse.json(newUser);
  } catch (err: any) {
    console.error('Error registering counselor:', err);
    return NextResponse.json({ message: err.message || 'Internal server error' }, { status: 500 });
  }
}
