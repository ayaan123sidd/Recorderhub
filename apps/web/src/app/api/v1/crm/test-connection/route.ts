import { NextResponse } from 'next/server';
import { testPharmllyConnection } from '@/lib/pharmlly-client';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json().catch(() => ({}));
    const result = await testPharmllyConnection({
      baseUrl: body.baseUrl,
      accessKey: body.accessKey,
      secretKey: body.secretKey,
    });

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      {
        ok: false,
        message: err.message || 'Error testing Pharmlly connection',
      },
      { status: 500 }
    );
  }
}
