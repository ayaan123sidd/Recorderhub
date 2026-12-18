import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';

interface SesEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

let client: SESClient | undefined;

export async function sendSesEmail({ to, subject, html, text }: SesEmail): Promise<void> {
  const region = process.env.AWS_REGION?.trim();
  const from = process.env.SES_FROM_EMAIL?.trim();
  if (!region || !from) {
    throw new Error('AWS_REGION and SES_FROM_EMAIL are required');
  }

  // SES has no idempotency key for SendEmail. Avoid automatic retries after an uncertain response.
  client ??= new SESClient({ region, maxAttempts: 1 });
  await client.send(
    new SendEmailCommand({
      Source: from,
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: {
          Html: { Data: html, Charset: 'UTF-8' },
          Text: { Data: text, Charset: 'UTF-8' },
        },
      },
    }),
    { abortSignal: AbortSignal.timeout(10_000) },
  );
}
