// Runner da suíte de RLS (spec 2026-10-28): sobe a stack local do Supabase,
// aplica as migrações soltas supabase/NN_*.sql em ordem lexical (banco local
// fresco, ON_ERROR_STOP=1) e roda `supabase test db` (pgTAP em supabase/tests).
// Sem dependências: só módulos nativos. É o MESMO comando que o CI executa
// (ci.yml → job db-tests), então o que passa aqui passa lá.
//
// Uso: node scripts/db-test.mjs   (também: pnpm test:db)
// Sai com o código de saída do passo que falhou; imprime [db-test] OK no fim.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATION_RE = /^\d{2}_.+\.sql$/;

/** Roda com shell (no Windows a CLI do Supabase é supabase.cmd). */
const sh = (command, options = {}) => spawnSync(command, { shell: true, ...options });

/** Prefixo da CLI: binário global (CI, action-setup) ou npx (local). */
function resolveSupabaseCli() {
  for (const prefix of ["supabase", "npx supabase"]) {
    if (sh(`${prefix} --version`, { stdio: "pipe" }).status === 0) return prefix;
  }
  console.error("[db-test] Supabase CLI não encontrada (nem global nem via npx).");
  process.exit(1);
}

function ensureStack(cli) {
  // Migrações não são idempotentes como conjunto (ex.: a 01 recria a view
  // restaurants_public sem colunas que a 02/03/05 passaram a ter →
  // "cannot drop columns from view" no rerun). Então TODA rodada começa com
  // volumes apagados e banco fresco, igual ao CI.
  sh(`${cli} stop --no-backup`, { stdio: "pipe" });
  console.error("[db-test] supabase start (stack limpa)...");
  // Stack mínima para a suíte: só postgres + gotrue (schema auth) +
  // storage-api (schema storage). Os demais serviços são irrelevantes para
  // pgTAP e dobram o pull de imagens (carga que derruba o Docker local).
  const excluded =
    "imgproxy,kong,mailpit,postgrest,postgres-meta,realtime,studio,edge-runtime,logflare,vector,supavisor";
  const started = sh(`${cli} start --exclude ${excluded}`, { stdio: "inherit" });
  if (started.status !== 0) {
    console.error("[db-test] supabase start falhou (Docker rodando?)");
    process.exit(started.status ?? 1);
  }
}

function dbContainer() {
  const out = sh(`docker ps --filter "name=supabase_db_" --format "{{.Names}}"`, {
    stdio: "pipe",
  });
  const name = String(out.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!name) {
    console.error("[db-test] container supabase_db_* não encontrado após start.");
    process.exit(1);
  }
  return name;
}

function applyMigrations(container) {
  const files = readdirSync(path.join(ROOT, "supabase"))
    .filter((file) => MIGRATION_RE.test(file))
    .sort();

  for (const file of files) {
    const sql = readFileSync(path.join(ROOT, "supabase", file), "utf8");
    const result = sh(
      `docker exec -i ${container} psql -U postgres -v ON_ERROR_STOP=1 -q -f -`,
      { input: sql, encoding: "utf8" },
    );
    if (result.status !== 0) {
      console.error(`\n[db-test] migração falhou: ${file}`);
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exit(result.status ?? 1);
    }
  }
  console.log(`[db-test] ${files.length} migrações aplicadas.`);
}

function main() {
  const cli = resolveSupabaseCli();
  ensureStack(cli);
  applyMigrations(dbContainer());

  const tests = sh(`${cli} test db`, { stdio: "inherit" });
  const code = tests.status ?? 1;
  // Devolve a RAM da stack local ao fim do run (o próximo run recomeça com
  // volumes frescos via ensureStack). Ajuda na máquina com Docker apertado.
  sh(`${cli} stop`, { stdio: "pipe" });
  if (code !== 0) process.exit(code);
  console.log("[db-test] OK");
}

main();
