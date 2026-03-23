import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Wheel Dashboard Cloud',
  description: 'Wheel strategy dashboard with Supabase auth and IBKR Flex import.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
