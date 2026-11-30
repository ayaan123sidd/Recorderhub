import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { SystemSettingModel } from '@/lib/models';
import { getPharmllyCredentials } from '@/lib/pharmlly-client';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const creds = await getPharmllyCredentials();
    return NextResponse.json({
      baseUrl: creds.baseUrl || 'https://pharmlly.com',
      accessKey: creds.accessKey ? `${creds.accessKey.slice(0, 4)}••••••••` : '',
      hasAccessKey: Boolean(creds.accessKey),
      hasSecretKey: Boolean(creds.secretKey),
      isConfigured: Boolean(creds.accessKey && creds.secretKey),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json().catch(() => ({}));

    const baseUrl = (body.baseUrl || 'https://pharmlly.com').trim().replace(/\/+$/, '');
    const accessKey = (body.accessKey || '').trim();
    const secretKey = (body.secretKey || '').trim();

    if (baseUrl) {
      await (SystemSettingModel as any).findOneAndUpdate(
        { key: 'pharmlly_base_url' },
        { $set: { value: baseUrl, description: 'Pharmlly CRM Base API URL', updatedBy: 'Admin' } },
        { upsert: true }
      ).exec();
    }

    if (accessKey && !accessKey.includes('••••')) {
      await (SystemSettingModel as any).findOneAndUpdate(
        { key: 'pharmlly_api_access_key' },
        { $set: { value: accessKey, description: 'Pharmlly API Access Key (x-api-access-key)', updatedBy: 'Admin' } },
        { upsert: true }
      ).exec();
    }

    if (secretKey && !secretKey.includes('••••')) {
      await (SystemSettingModel as any).findOneAndUpdate(
        { key: 'pharmlly_api_secret_key' },
        { $set: { value: secretKey, description: 'Pharmlly API Secret Key (x-api-secret-key)', updatedBy: 'Admin' } },
        { upsert: true }
      ).exec();
    }

    return NextResponse.json({
      success: true,
      message: 'Pharmlly CRM configuration updated successfully.',
      baseUrl,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update CRM settings' }, { status: 500 });
  }
}
