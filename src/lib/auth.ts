import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "./backend";
import type { PrintSettings, QrStyle, Role, SecuritySettings } from "../data";
import { normalizeTheme, type ThemeSettings } from "./theme";
import { normalizePrintSettings, normalizeQrStyle, normalizeSecuritySettings } from "../data";
import { normalizeSocialLinks, type SocialLinks } from "./profile";
import { normalizeIssuer, type Issuer } from "./issuer";

export type Restaurant = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  city: string | null;
  monthly_price: number;
  logo_url: string;
  banner_url: string;
  theme_color: string;
  published: boolean;
  qr_style: QrStyle | null;
  // Perfil exibido na página pública do restaurante (migração 03).
  description: string;
  hours: string;
  address: string;
  phone: string;
  // Perfil público complementar (migração 37). Ausentes no banco antigo =
  // vazios, preservando o visual atual até o dono rodar a migração.
  cep: string;
  social_links: SocialLinks;
  // Emitente do recibo (migração 41) - sempre normalizado (vazio por padrão).
  issuer: Issuer;
  // Fim do trial de 7 dias (migração 04). Opcional de propósito: a cadeia de
  // fallback do select pode entregar um registro sem a chave - `undefined`
  // (não veio) ≠ `null` (veio vazia) e `subscriptionState()` depende dessa
  // diferença para o fail-open. NÃO defaultar para `null`.
  trial_ends_at?: string | null;
  // Tema do cardápio (migração 05) - null/undefined = defaults (pixel idêntico ao atual).
  theme: ThemeSettings | undefined;
  // Preferências de impressora do KDS (migração 10) - null = banco antigo,
  // o consumo aplica DEFAULT_PRINT_SETTINGS.
  print_settings: PrintSettings | null;
  // Régua anti-fraude do QR (migração 11) - null = banco antigo, o consumo
  // aplica DEFAULT_SECURITY_SETTINGS. Não defaultar aqui: a cadeia de fallback
  // do select usa a presença do campo para saber que a migração entrou.
  security_settings: SecuritySettings | null;
};

// Banco rodando o 01_schema.sql antigo (sem as colunas novas): o select
// falha, caímos no select legado e esta normalização aplica os defaults -
// cardápio publicado e sem identidade customizada (comportamento de antes).
export function normalizeRestaurant(row: Record<string, unknown>): Restaurant {
  const text = (value: unknown, fallback = "") =>
    typeof value === "string" && value ? value : fallback;
  return {
    id: String(row.id ?? ""),
    name: text(row.name),
    slug: text(row.slug),
    plan: text(row.plan),
    status: text(row.status),
    city: typeof row.city === "string" ? row.city : null,
    monthly_price: Number(row.monthly_price ?? 0),
    logo_url: text(row.logo_url),
    banner_url: text(row.banner_url),
    theme_color: text(row.theme_color, "#1e4433"),
    published: typeof row.published === "boolean" ? row.published : true,
    qr_style: row.qr_style ? normalizeQrStyle(row.qr_style) : null,
    description: text(row.description),
    hours: text(row.hours),
    address: text(row.address),
    phone: text(row.phone),
    cep: text(row.cep),
    social_links: normalizeSocialLinks(row.social_links),
    issuer: normalizeIssuer(row.issuer),
    // `undefined` = coluna nem selecionada (banco sem a migração 04);
    // `null` = selecionada e vazia. `subscriptionState()` lê essa diferença,
    // então aqui NÃO se defaulta para `null`.
    trial_ends_at:
      typeof row.trial_ends_at === "string"
        ? row.trial_ends_at
        : row.trial_ends_at === null
          ? null
          : undefined,
    theme: row.theme ? normalizeTheme(row.theme) : undefined,
    print_settings: normalizePrintSettings(row.print_settings),
    security_settings: normalizeSecuritySettings(row.security_settings),
  };
}

export type Membership = {
  role: Role;
  restaurant: Restaurant;
};

export const isSuperAdmin = (user: User | undefined | null) =>
  user?.app_metadata?.role === "super_admin";

const NOT_CONFIGURED = "Serviço de autenticação não configurado. Fale com o suporte.";

// Regra única de senha usada em todas as telas (cadastro, recuperação e config).
// O backend só valida comprimento, a composição é responsabilidade nossa.
export function passwordError(value: string): string | null {
  if (value.length < 8) return "Use pelo menos 8 caracteres.";
  if (!/[A-Z]/.test(value)) return "Inclua ao menos uma letra maiúscula.";
  if (!/\d/.test(value)) return "Inclua ao menos um número.";
  if (!/[^\da-zA-Z]/.test(value)) return "Inclua ao menos um símbolo (ex.: !@#).";
  return null;
}

// Lê o token de recuperação que o link do e-mail manda na URL.
export function readRecoveryHash(): boolean {
  const hash = window.location.hash;
  if (!hash.includes("access_token") && !hash.includes("refresh_token")) return false;
  return new URLSearchParams(hash.slice(1)).get("type") === "recovery";
}

export function clearUrlHash(): void {
  window.history.replaceState({}, "", window.location.pathname + window.location.search);
}

export async function requestPasswordReset(email: string): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/redefinir-senha`,
  });
  if (error) return translate(error.message);
  return null;
}

export async function setUserPassword(password: string): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const ruleError = passwordError(password);
  if (ruleError) return ruleError;
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return translate(error.message);
  return null;
}

export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const ruleError = passwordError(input.newPassword);
  if (ruleError) return ruleError;
  if (input.newPassword === input.currentPassword)
    return "A nova senha deve ser diferente da atual.";
  const { data: current } = await supabase.auth.getSession();
  const email = current.session?.user.email;
  if (!email) return "Sessão expirada. Entre novamente.";
  const { error: verify } = await supabase.auth.signInWithPassword({
    email,
    password: input.currentPassword,
  });
  if (verify) return "Senha atual incorreta.";
  const { error } = await supabase.auth.updateUser({ password: input.newPassword });
  if (error) return translate(error.message);
  // Mantém esta sessão ativa e derruba as antigas (a senha mudou).
  await supabase.auth.signOut({ scope: "others" });
  return null;
}

// profiles.name alimenta a lista de equipe no painel; user_metadata.name
// alimenta o cabeçalho. Os dois precisam casar, então salvamos em tandem.
export async function updateAccountProfile(input: {
  userId: string;
  name: string;
}): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const name = input.name.trim();
  if (!name) return "Informe o seu nome.";
  const { data, error: profileError } = await supabase
    .from("profiles")
    .update({ name })
    .eq("id", input.userId)
    .select("id");
  if (profileError) return profileError.message;
  if (!data?.length) return "Não foi possível atualizar o seu perfil.";
  const { error } = await supabase.auth.updateUser({ data: { name } });
  return error ? translate(error.message) : null;
}

// ---------------------------------------------------------------- MFA (TOTP)

export type MfaEnrollment = { factorId: string; uri: string; secret: string };

export const activeMfaFactor = (session: Session | null | undefined) =>
  session?.user.factors?.find(
    (factor) => factor.status === "verified" && factor.factor_type === "totp",
  ) ?? null;

function translateMfa(message: string): string {
  if (/mfa_verification_failed|invalid.*(code|otp)|incorrect.*(code|otp)/i.test(message))
    return "Código incorreto ou expirado. Gere o código novo no aplicativo.";
  if (/insufficient_aal/i.test(message))
    return "Confirme a verificação em duas etapas antes de continuar.";
  if (/mfa_verified_factor_exists/i.test(message))
    return "Já existe um aplicativo configurado nesta conta.";
  if (/mfa_factor_not_found/i.test(message))
    return "A configuração não foi encontrada. Ative novamente.";
  if (/too many|rate limit/i.test(message)) return "Muitas tentativas. Aguarde alguns minutos.";
  return translate(message);
}

// Sessão em aal1 com fator TOTP verificado = ainda falta o segundo fator.
// É local (decodifica o JWT), sem chamada de rede. Falha aberta: travar o
// usuário na tela de carregamento seria pior do que pular a checagem.
export async function getPendingMfa(): Promise<{ factorId: string } | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return null;
    if (data.nextLevel !== "aal2" || data.currentLevel === "aal2") return null;
    const { data: current } = await supabase.auth.getSession();
    const factor = activeMfaFactor(current.session);
    return factor ? { factorId: factor.id } : null;
  } catch {
    return null;
  }
}

export async function enrollMfa(): Promise<{ data: MfaEnrollment | null; error: string | null }> {
  if (!supabase) return { data: null, error: NOT_CONFIGURED };
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Aplicativo autenticador",
    issuer: "QR Mesa Cardapio",
  });
  if (error) return { data: null, error: translateMfa(error.message) };
  if (!data.totp) return { data: null, error: "Não foi possível gerar o QR Code. Tente de novo." };
  return {
    data: { factorId: data.id, uri: data.totp.uri, secret: data.totp.secret },
    error: null,
  };
}

export async function confirmMfa(factorId: string, code: string): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) return "Informe o código de 6 dígitos.";
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: digits });
  return error ? translateMfa(error.message) : null;
}

export async function disableMfa(factorId: string): Promise<string | null> {
  if (!supabase) return NOT_CONFIGURED;
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  return error ? translateMfa(error.message) : null;
}

// Revisão dos textos legais exibidos em /termos e /privacidade. Mudou o
// texto mostrado ao usuário? Some +1 aqui - é o `terms_version` gravado como
// prova do aceite no cadastro (auditoria 2026-10-29, item 17).
export const LEGAL_TERMS_VERSION = "2026-10";

export async function signUp(input: {
  email: string;
  password: string;
  restaurantName: string;
  plan: "basico" | "profissional";
  name?: string;
  termsAccepted: boolean;
}): Promise<{ error: string | null; needsConfirmation: boolean }> {
  if (!supabase) return { error: NOT_CONFIGURED, needsConfirmation: false };
  // Prova do aceite (auditoria item 17): o checkbox do cadastro precisa ter
  // sido marcado E a prova vai em `user_metadata`, que o Supabase grava em
  // auth.users NO ATO do signUp - no servidor, com timestamp do provedor e
  // sobrevivendo à confirmação de e-mail (não depende de sessão depois).
  if (!input.termsAccepted)
    return { error: "Aceite os termos para continuar.", needsConfirmation: false };
  const acceptedAt = new Date().toISOString();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: {
        name: input.name ?? input.email.split("@")[0],
        restaurant_name: input.restaurantName,
        plan: input.plan,
        terms_accepted_at: acceptedAt,
        terms_version: LEGAL_TERMS_VERSION,
        privacy_accepted_at: acceptedAt,
      },
    },
  });
  if (error) return { error: translate(error.message), needsConfirmation: false };
  return { error: null, needsConfirmation: !data.session };
}

export async function signIn(input: {
  email: string;
  password: string;
}): Promise<{ error: string | null; superAdmin: boolean }> {
  if (!supabase) return { error: NOT_CONFIGURED, superAdmin: false };
  const { data, error } = await supabase.auth.signInWithPassword(input);
  if (error) return { error: translate(error.message), superAdmin: false };
  return { error: null, superAdmin: isSuperAdmin(data.session?.user) };
}

export async function signOut(): Promise<void> {
  if (supabase) await supabase.auth.signOut();
}

const MEMBER_RESTAURANT_FIELDS = "id, name, slug, plan, status, city, monthly_price, owner_id";
const MEMBER_IDENTITY_FIELDS = "logo_url, banner_url, theme_color, published, qr_style";
const MEMBER_PROFILE_FIELDS = "description, hours, address, phone";
// `trial_ends_at` só no primeiro select da cadeia: se o banco ainda não rodou
// a migração 04, o select falha e caímos no passo seguinte - que tem as mesmas
// colunas menos a data. Assim a tela de configuração não perde `description`/
// `theme` só por ter faltado o 04 (desconhecido = fail-open no predicado).
const MEMBER_TRIAL_FIELDS = "trial_ends_at";
const MEMBER_BRAND_FIELDS = `${MEMBER_RESTAURANT_FIELDS}, ${MEMBER_IDENTITY_FIELDS}, ${MEMBER_PROFILE_FIELDS}, theme, ${MEMBER_TRIAL_FIELDS}`;
const MEMBER_BRAND_NO_TRIAL = `${MEMBER_RESTAURANT_FIELDS}, ${MEMBER_IDENTITY_FIELDS}, ${MEMBER_PROFILE_FIELDS}, theme`;
const MEMBER_LEGACY_FIELDS = `${MEMBER_RESTAURANT_FIELDS}, ${MEMBER_IDENTITY_FIELDS}`;
// `print_settings` (migração 10) entra só na frente da cadeia, pelo mesmo
// motivo do `trial_ends_at`: banco sem a 10 perde só a preferência da
// impressora (default 80mm/auto-print off), mantendo tema, trial e perfil.
const MEMBER_BRAND_PRINT = `${MEMBER_BRAND_FIELDS}, print_settings`;
// S8: `security_settings` (migração 11) é o degrau mais alto da mesma cadeia.
// Banco sem a 11 perde só a régua anti-fraude (defaults: GPS desligado,
// alerta de R$ 150) e o painel continua abrindo com tema, trial e impressão.
const MEMBER_BRAND_SECURITY = `${MEMBER_BRAND_PRINT}, security_settings`;
// Migração 37: CEP e redes sociais entram no degrau mais alto. Banco antigo
// perde só esses dois campos e o painel continua abrindo com o perfil atual.
const MEMBER_BRAND_SOCIAL = `${MEMBER_BRAND_SECURITY}, cep, social_links`;
// Migração 41: `issuer` entra no degrau mais alto. Banco antigo perde só o
// emitente do recibo (default vazio) e o painel continua abrindo com tema,
// perfil e impressão - fail-open idêntico ao padrão de `cep`/`print_settings`.
const MEMBER_BRAND_ISSUER = `${MEMBER_BRAND_SOCIAL}, issuer`;

const ACTIVE_RESTAURANT_KEY = "qrmesa_active_restaurant_id";
const SUPPORT_RESTAURANT_KEY = "qrmesa_support_restaurant_id";

export function getSupportRestaurantId(): string | null {
  try {
    return sessionStorage.getItem(SUPPORT_RESTAURANT_KEY);
  } catch {
    return null;
  }
}

export function setSupportRestaurantId(restaurantId: string | null): void {
  try {
    if (restaurantId) sessionStorage.setItem(SUPPORT_RESTAURANT_KEY, restaurantId);
    else sessionStorage.removeItem(SUPPORT_RESTAURANT_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function logAdminSupportAccess(restaurantId: string): Promise<void> {
  if (!supabase || !restaurantId) return;
  try {
    await supabase.rpc("log_admin_support_access", { p_restaurant_id: restaurantId });
  } catch {
    // migração 50 ainda pode não ter sido aplicada
  }
}

export async function fetchRestaurantAsAdmin(restaurantId: string): Promise<Membership | null> {
  const client = supabase;
  if (!client || !restaurantId) return null;
  const query = (fields: string) =>
    client.from("restaurants").select(fields).eq("id", restaurantId).maybeSingle();
  let { data, error } = await query(MEMBER_BRAND_ISSUER);
  if (error) ({ data, error } = await query(MEMBER_BRAND_SOCIAL));
  if (error) ({ data, error } = await query(MEMBER_BRAND_SECURITY));
  if (error) ({ data, error } = await query(MEMBER_BRAND_PRINT));
  if (error) ({ data, error } = await query(MEMBER_BRAND_FIELDS));
  if (error) ({ data, error } = await query(MEMBER_BRAND_NO_TRIAL));
  if (error) ({ data, error } = await query(MEMBER_LEGACY_FIELDS));
  if (error) ({ data, error } = await query(MEMBER_RESTAURANT_FIELDS));
  if (error || !data) return null;
  return {
    role: "dono",
    restaurant: normalizeRestaurant(data as unknown as Record<string, unknown>),
  };
}

export function getPreferredRestaurantId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_RESTAURANT_KEY);
  } catch {
    return null;
  }
}

export function setPreferredRestaurantId(restaurantId: string): void {
  try {
    localStorage.setItem(ACTIVE_RESTAURANT_KEY, restaurantId);
  } catch {
    // ignore storage errors
  }
}

export async function fetchAllMemberships(userId: string): Promise<Membership[]> {
  const client = supabase;
  if (!client) return [];
  const query = (fields: string) =>
    client.from("restaurant_members").select(`role, restaurants(${fields})`).eq("user_id", userId);
  let { data, error } = await query(MEMBER_BRAND_ISSUER);
  if (error) ({ data, error } = await query(MEMBER_BRAND_SOCIAL));
  if (error) ({ data, error } = await query(MEMBER_BRAND_SECURITY));
  if (error) ({ data, error } = await query(MEMBER_BRAND_PRINT));
  if (error) ({ data, error } = await query(MEMBER_BRAND_FIELDS));
  if (error) ({ data, error } = await query(MEMBER_BRAND_NO_TRIAL));
  if (error) ({ data, error } = await query(MEMBER_LEGACY_FIELDS));
  if (error) ({ data, error } = await query(MEMBER_RESTAURANT_FIELDS));
  if (error || !data?.length) return [];
  const rows = data as unknown as {
    role: Role;
    restaurants: Record<string, unknown> | Record<string, unknown>[] | null;
  }[];
  const entries: (Membership & { owner_id: string | null })[] = [];
  for (const row of rows) {
    const restaurant = Array.isArray(row.restaurants) ? row.restaurants[0] : row.restaurants;
    if (!restaurant) continue;
    entries.push({
      role: row.role,
      restaurant: normalizeRestaurant(restaurant),
      owner_id: (restaurant.owner_id as string | null) ?? null,
    });
  }
  return entries.sort((a, b) => {
    const aOwned = a.owner_id === userId ? 0 : 1;
    const bOwned = b.owner_id === userId ? 0 : 1;
    return aOwned - bOwned;
  });
}

export async function fetchMembership(userId: string): Promise<Membership | null> {
  const entries = await fetchAllMemberships(userId);
  if (!entries.length) return null;
  const preferred = getPreferredRestaurantId();
  if (preferred) {
    const found = entries.find((entry) => entry.restaurant.id === preferred);
    if (found) return found;
  }
  return entries[0];
}

function translate(message: string): string {
  if (/invalid login credentials/i.test(message)) return "E-mail ou senha inválidos.";
  if (/email not confirmed/i.test(message))
    return "Confirme seu e-mail antes de entrar. Caixa de entrada e spam.";
  if (/already registered/i.test(message)) return "Já existe uma conta com este e-mail.";
  if (/password should be at least/i.test(message))
    return "A senha deve ter pelo menos 8 caracteres.";
  if (/same password/i.test(message)) return "A nova senha deve ser diferente da atual.";
  if (/weak_password|Password should/i.test(message))
    return "A senha não atende aos requisitos de segurança.";
  if (/recovery.*not found|invalid.*token|token.*expired/i.test(message))
    return "Este link expirou ou já foi usado. Peça um novo.";
  if (/rate limit|too many/i.test(message))
    return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  return message;
}

export type AuthApi = {
  configured: boolean;
  signUp: typeof signUp;
  signIn: typeof signIn;
};

export const authApi: AuthApi = {
  configured: Boolean(supabase),
  signUp,
  signIn,
};

export type SessionState = {
  session: Session | null;
  ready: boolean;
};
