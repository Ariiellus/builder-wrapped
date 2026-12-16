import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Builder Wrapped — GitHub Year in Review",
  description:
    "Enter one or more GitHub usernames to generate your animated Builder Wrapped story, vertical card, and video from public repositories.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-[#f6f5ef] text-[#15151a] antialiased">
        {children}
      </body>
    </html>
  );
}
