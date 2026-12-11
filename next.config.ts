import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: { unoptimized: true }, // картинок в приложении нет: sharp (45 МБ) в образ не нужен
  // PGlite грузит свои WASM-файлы с диска: не вшиваем пакет в сборку
  serverExternalPackages: ["@electric-sql/pglite"],
  // не тащим в образ исходники и служебные каталоги: нужные db/ и seed/ копирует Dockerfile
  outputFileTracingExcludes: {
    "*": ["./lex-probe/**", "./scripts/**", "./src/**", "./deploy/**", "./docs/**", "./seed/**", "./db/**", "./*.md", "./node_modules/@img/**", "./node_modules/sharp/**"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
