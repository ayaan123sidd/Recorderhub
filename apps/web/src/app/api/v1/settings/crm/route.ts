import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { SystemSettingModel } from '@/lib/models';
import { clearPharmllyCredentialCache, getPharmllyCredentials, testPharmllyConnection } from '@/lib/pharmlly-client';
import { requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';

const KEY_SETTINGS = ['pharmlly_api_access_key', 'pharmlly_api_secret_key'];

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
      // Where the keys in use come from: 'settings' (saved here), 'env' (server env file) or 'none'
      source: creds.source,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * Saves Pharmlly keys (Super Admin). Both keys are required together, and they are tested
 * against Pharmlly first: keys that Pharmlly rejects are never saved.
 * Body: { baseUrl?, accessKey, secretKey } or { clearSavedKeys: true } to go back to the server env keys.
 */
export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const body = await req.json().catch(() => ({}));

    if (body.clearSavedKeys === true) {
      await (SystemSettingModel as any).deleteMany({ key: { $in: KEY_SETTINGS } }).exec();
      clearPharmllyCredentialCache();
      const creds = await getPharmllyCredentials();
      return NextResponse.json({
        success: true,
        message: creds.source === 'env'
          ? 'Saved keys removed. Using the keys from the server env.'
          : 'Saved keys removed. No Pharmlly keys are configured now.',
        source: creds.source,
      });
    }

    const baseUrl = String(body.baseUrl || 'https://pharmlly.com').trim().replace(/\/+$/, '');
    const accessKey = String(body.accessKey || '').trim();
    const secretKey = String(body.secretKey || '').trim();
    const isMasked = (v: string) => v.includes('••••');

    if (!accessKey || !secretKey || isMasked(accessKey) || isMasked(secretKey)) {
      return NextResponse.json(
        { success: false, error: 'Enter both the new Access Key and the new Secret Key.' },
        { status: 400 }
      );
    }
    if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
      return NextResponse.json({ success: false, error: 'Enter a valid Base API URL (https://…).' }, { status: 400 });
    }

    // Never save keys that Pharmlly rejects
    const test = await testPharmllyConnection({ baseUrl, accessKey, secretKey });
    if (!test.ok) {
      return NextResponse.json(
        { success: false, error: `Keys not saved. ${test.message}` },
        { status: 400 }
      );
    }

    const updatedBy = String(auth.user?.email || 'Super Admin');
    const save = (key: string, value: string, description: string) =>
      (SystemSettingModel as any)
        .findOneAndUpdate({ key }, { $set: { value, description, updatedBy } }, { upsert: true })
        .exec();
    await Promise.all([
      save('pharmlly_base_url', baseUrl, 'Pharmlly CRM Base API URL'),
      save('pharmlly_api_access_key', accessKey, 'Pharmlly API Access Key (x-api-access-key)'),
      save('pharmlly_api_secret_key', secretKey, 'Pharmlly API Secret Key (x-api-secret-key)'),
    ]);
    clearPharmllyCredentialCache();

    return NextResponse.json({
      success: true,
      message: 'Pharmlly keys tested and saved. They are in use now.',
      baseUrl,
      source: 'settings',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Failed to update CRM settings' }, { status: 500 });
  }
}
