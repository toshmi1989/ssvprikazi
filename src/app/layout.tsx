import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Буйруқ — буйруқлар бўйича маслаҳатчи",
  description: "Буйруқ ва меъёрий-ҳуқуқий ҳужжат лойиҳаларини тайёрлаш ва рецензия қилиш учун шахсий платформа",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="uz" className="h-full antialiased">
      <body className="min-h-full flex text-stone-900">
        <Sidebar />
        <main className="flex-1 min-w-0 px-4 md:px-8 py-8 pb-24 md:pb-8 max-w-6xl">{children}</main>
      </body>
    </html>
  );
}
