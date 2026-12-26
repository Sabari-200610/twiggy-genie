import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "AI-powered food ordering assistant",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
