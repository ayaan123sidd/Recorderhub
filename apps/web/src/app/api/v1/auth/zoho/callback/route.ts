import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    { message: 'Zoho SSO callback is not configured for this workspace yet.' },
    { status: 501 }
  );
}
