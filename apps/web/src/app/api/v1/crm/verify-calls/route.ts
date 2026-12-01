import { NextResponse } from 'next/server';
import { Types } from 'mongoose';
import { connectToDatabase } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { crmCallProjection, verifyCallWithPharmlly } from '@/lib/pharmlly-service';
import { requireAdmin } from '@/lib/require-session';

export const maxDuration = 30;

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const ids: unknown = body?.callIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 10 ||
    !ids.every((id) => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id))) {
    return NextResponse.json({ message: 'Provide up to 10 call IDs.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const calls = await (CallModel as any)
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .select(crmCallProjection)
      .lean()
      .exec();

    const verified = await Promise.all(calls.map(verifyCallWithPharmlly));
    return NextResponse.json({ calls: verified.filter(Boolean) });
  } catch (err) {
    console.error('Error verifying displayed calls with Pharmlly:', err);
    return NextResponse.json({ message: 'Could not verify calls with Pharmlly.' }, { status: 500 });
  }
}
