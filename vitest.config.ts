import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Config de teste separada do vite.config.ts de propósito: a config do app
// carrega os plugins do Figma Make (site.json, overlay, kit) - nenhum deles
// existe no CI nem ajuda aqui. O que importa é o mesmo alias e o mesmo jsx.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // 56 arquivos em jsdom em paralelo deixam testes de userEvent bem acima
    // dos 5s padrão em máquinas carregadas (os `it(..., 15000)` já existentes
    // mostravam isso). 15s globais evitam timeout por contention, não por lógica.
    testTimeout: 15000,
  },
});
