import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Undertow — Remediation Verdict Console',
  description: 'Supply-chain blast radius and remediation verification on HydraDB.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
