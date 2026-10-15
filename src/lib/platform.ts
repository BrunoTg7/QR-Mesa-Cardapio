import { supabase } from "./backend";

// Chamadas à Edge Function `admin-users` (único ponto que usa service_role).
export type PlatformAdmin = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
};

const NOT_CONFIGURED = "Serviço não configurado. Fale com o suporte.";

type Envelope = { admins?: PlatformAdmin[]; error?: string };

async function invoke(
  body: Record<string, unknown>,
): Promise<{ data: Envelope | null; error: string | null }> {
  if (!supabase) return { data: null, error: NOT_CONFIGURED };
  try {
    const { data, error } = await supabase.functions.invoke("admin-users", { body });
    if (error) {
      // Em status não-2xx o payload amigável vem no corpo da resposta
      // (FunctionsHttpError.context), não em error.message.
      const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
      if (context && typeof context.json === "function") {
        try {
          const payload = (await context.json()) as Envelope;
          if (payload?.error) return { data: payload, error: payload.error };
        } catch {
          // corpo ilegível: cai no error.message abaixo
        }
      }
      return { data: null, error: error.message };
    }
    return { data: (data as Envelope) ?? null, error: null };
  } catch (caught) {
    return { data: null, error: caught instanceof Error ? caught.message : "Falha inesperada." };
  }
}

export async function listPlatformAdmins(): Promise<{
  admins: PlatformAdmin[];
  error: string | null;
}> {
  const { data, error } = await invoke({ action: "list" });
  if (error) return { admins: [], error };
  return { admins: data?.admins ?? [], error: null };
}

export async function invitePlatformAdmin(email: string): Promise<string | null> {
  const { error } = await invoke({ action: "invite", email });
  return error;
}

export async function promotePlatformAdmin(email: string): Promise<string | null> {
  const { error } = await invoke({ action: "promote", email });
  return error;
}

export async function demotePlatformAdmin(userId: string): Promise<string | null> {
  const { error } = await invoke({ action: "demote", userId });
  return error;
}
