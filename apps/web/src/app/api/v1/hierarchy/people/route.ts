// People the signed-in user may pick in the dashboard "Person" filter (any role).
// Super Admin: everyone. Others: themselves + everyone below them in the hierarchy.
// A counselor gets only themselves, so the filter never reveals anyone else.

import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { requireSession } from '@/lib/require-session';
import { getAccessLevel, getFilterablePeople } from '@/lib/access-control';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const people = await getFilterablePeople(auth.user);
    return NextResponse.json({
      selfId: String(auth.user?._id || ''),
      level: getAccessLevel(auth.user?.role),
      people,
    });
  } catch (err: any) {
    console.error('Error loading filter people:', err);
    return NextResponse.json({ message: 'Could not load people.' }, { status: 500 });
  }
}
