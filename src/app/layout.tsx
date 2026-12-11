import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Буйруқ — наставник по проектам приказов",
  description: "Личная платформа для подготовки и рецензии проектов приказов и НПА",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className="h-full antialiased">
      <body className="min-h-full flex bg-stone-50 text-stone-900">
        <Sidebar />
        <main className="flex-1 min-w-0 px-8 py-8 max-w-5xl">{children}</main>
      </body>
    </html>
  );
}
