import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RegisterServiceWorker } from "@/components/register-sw";
import { AuthGate } from "@/components/auth-gate";

export const instant = false;

export const metadata: Metadata = {
  title: "Vencimentos | ASC",
  description: "Controle os prazos dos seus veículos",
  manifest: "/manifest.webmanifest",
  icons: {
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#173c35",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full">
      <body className="min-h-full">
        <RegisterServiceWorker />
        <AuthGate>{children}</AuthGate>
      </body>
    </html>
  );
}
