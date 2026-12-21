import { NextResponse } from 'next/server';
import { testPharmllyConnection } from '@/lib/pharmlly-client';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json().catch(() => ({}));
    // Testing a new key needs both keys; otherwise a new key would be paired with the old one
    if (Boolean(body.accessKey) !== Boolean(body.secretKey)) {
      return NextResponse.json({
        ok: false,
        message: 'To test new keys, enter both the Access Key and the Secret Key.',
      });
    }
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
