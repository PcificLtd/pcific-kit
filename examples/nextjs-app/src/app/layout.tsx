import type { ReactNode } from "react";

export const metadata = {
  title: "PCIFIC Next.js App Router Starter",
  description: "Safeguard embed, origin-checked session route, and verified webhooks.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: "2rem auto", maxWidth: 720 }}>
        {children}
      </body>
    </html>
  );
}
