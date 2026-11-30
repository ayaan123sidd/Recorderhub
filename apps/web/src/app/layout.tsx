import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { ClientProviders } from '@/components/AudioPlayer/ClientProviders';
import { PageTransition } from '@/components/PageTransition';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'RecordHub | Sales Call Intelligence Platform',
  description: 'Call Tracking & Recording Intelligence Platform for Academically Global',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-canvas text-ink font-sans">
        <ClientProviders>
          <PageTransition>{children}</PageTransition>
        </ClientProviders>
        <SpeedInsights />
      </body>
    </html>
  );
}
