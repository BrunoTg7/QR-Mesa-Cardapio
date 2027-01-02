// Painel de domínio próprio por restaurante (migração 49).
// Permite configurar cardapio.seurestaurante.com.br (ou domínio raiz),
// copiar os registros DNS e sincronizar/verificar com a Vercel (/api/custom-domain).
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Globe, RefreshCw, Trash2 } from "lucide-react";
import {
  fetchCustomDomain,
  isValidCustomDomain,
  normalizeDomain,
  saveCustomDomain,
  syncDomainWithVercel,
  VERCEL_A_RECORD_IP,
  VERCEL_CNAME_TARGET,
} from "./lib/customDomain";

export default function CustomDomainPanel({
  restaurantId,
  disabled = false,
}: {
  restaurantId: string;
  disabled?: boolean;
}) {
  const [domainInput, setDomainInput] = useState("");
  const [savedDomain, setSavedDomain] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "warn" | "error" } | null>(
    null,
  );
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchCustomDomain(restaurantId).then((info) => {
      if (cancelled) return;
      setSavedDomain(info.domain);
      setDomainInput(info.domain ?? "");
      setVerified(info.verified);
      // Quando SUPABASE_SERVICE_ROLE_KEY não está na Vercel, o status real vem direto da API.
      if (info.domain && !info.verified) {
        void syncDomainWithVercel({
          restaurantId,
          domain: info.domain,
          action: "verify",
        }).then((vercel) => {
          if (!cancelled && vercel.ok && vercel.verified) {
            setVerified(true);
          }
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setNotice({ text: `Copie manualmente: ${value}`, tone: "warn" });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || busy) return;
    setNotice(null);
    const cleaned = normalizeDomain(domainInput);
    if (cleaned && !isValidCustomDomain(cleaned)) {
      setNotice({
        text: "Informe um domínio válido (ex.: cardapio.seurestaurante.com.br), sem https:// nem /.",
        tone: "error",
      });
      return;
    }

    setBusy(true);
    const res = await saveCustomDomain(restaurantId, cleaned);
    setBusy(false);
    if (!res.ok) {
      setNotice({ text: res.error ?? "Não foi possível salvar o domínio.", tone: "error" });
      return;
    }

    setSavedDomain(res.domain ?? null);
    setDomainInput(res.domain ?? "");
    setVerified(false);

    if (!res.domain) {
      setNotice({ text: "Domínio próprio removido.", tone: "ok" });
      return;
    }

    // Tenta registrar automaticamente na Vercel se /api/custom-domain estiver configurado.
    const vercel = await syncDomainWithVercel({
      restaurantId,
      domain: res.domain,
      action: "add",
    });
    if (vercel.ok) {
      setVerified(Boolean(vercel.verified));
      setNotice({
        text:
          vercel.message ||
          "Domínio salvo e adicionado na Vercel! Configure o DNS abaixo e clique em Verificar DNS.",
        tone: "ok",
      });
    } else {
      setNotice({
        text:
          vercel.configured === false
            ? "Domínio salvo! Configure o DNS abaixo e adicione o domínio no painel da Vercel (Settings → Domains)."
            : `Domínio salvo no banco. ${vercel.error ?? "Adicione o domínio na Vercel manualmente."}`,
        tone: "warn",
      });
    }
  };

  const handleVerify = async () => {
    if (!savedDomain || verifying || disabled) return;
    setVerifying(true);
    setNotice(null);
    const vercel = await syncDomainWithVercel({
      restaurantId,
      domain: savedDomain,
      action: "verify",
    });
    setVerifying(false);
    if (vercel.ok) {
      setVerified(Boolean(vercel.verified));
      setNotice({
        text: vercel.verified
          ? "Domínio verificado e ativo com HTTPS!"
          : vercel.message || "DNS ainda propagando. Aguarde alguns minutos e tente novamente.",
        tone: vercel.verified ? "ok" : "warn",
      });
    } else {
      setNotice({
        text: vercel.error || "Não foi possível verificar automaticamente agora.",
        tone: "warn",
      });
    }
  };

  const handleRemove = async () => {
    if (!savedDomain || busy || disabled) return;
    setBusy(true);
    setNotice(null);
    const oldDomain = savedDomain;
    const res = await saveCustomDomain(restaurantId, "");
    setBusy(false);
    if (!res.ok) {
      setNotice({ text: res.error ?? "Erro ao remover domínio.", tone: "error" });
      return;
    }
    void syncDomainWithVercel({ restaurantId, domain: oldDomain, action: "remove" });
    setSavedDomain(null);
    setDomainInput("");
    setVerified(false);
    setNotice({ text: "Domínio próprio removido.", tone: "ok" });
  };

  const isApex = Boolean(savedDomain && savedDomain.split(".").length <= 2);
  const subLabel =
    savedDomain && !isApex ? savedDomain.split(".")[0] : "cardapio";

  return (
    <div className="mt-6 rounded-2xl border border-[#e6ebe4] bg-[#fafbf9] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe size={16} className="text-[#39885a]" />
            <h3 className="font-['Manrope'] text-[15px] font-extrabold text-[#1f3b2a]">
              Domínio próprio (white-label)
            </h3>
          </div>
          <p className="mt-1 max-w-[540px] text-[12px] leading-5 text-[#687a6b]">
            Use seu próprio endereço (ex.: <code>cardapio.seurestaurante.com.br</code>) para o
            cardápio, delivery e mesas abrirem direto no seu domínio, com HTTPS automático.
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-[11px] font-bold ${
            !savedDomain
              ? "bg-[#edf1eb] text-[#6d7d6f]"
              : verified
                ? "bg-[#e3f5e7] text-[#2f7a44]"
                : "bg-[#fff4dc] text-[#9b6a14]"
          }`}
        >
          {!savedDomain ? "Não configurado" : verified ? "Verificado ✓" : "Aguardando DNS"}
        </span>
      </div>

      <form onSubmit={handleSave} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          disabled={disabled || busy}
          placeholder="cardapio.seurestaurante.com.br"
          aria-label="Domínio próprio do restaurante"
          className="h-10 flex-1 rounded-xl border border-[#dce4da] bg-white px-3.5 text-[13px] text-[#1f3b2a] outline-none focus:border-[#3f7a58] disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={disabled || busy}
          className="btn-primary h-10 justify-center px-4 text-[12px] disabled:opacity-60"
        >
          {busy ? "Salvando..." : "Salvar domínio"}
        </button>
      </form>

      {notice && (
        <p
          role="status"
          className={`mt-3 rounded-xl px-3.5 py-2.5 text-[12px] font-semibold ${
            notice.tone === "ok"
              ? "bg-[#eaf7ed] text-[#2f7a44]"
              : notice.tone === "error"
                ? "bg-[#fff1ed] text-[#b0543c]"
                : "bg-[#fff8e6] text-[#8d6115]"
          }`}
        >
          {notice.text}
        </p>
      )}

      {savedDomain && (
        <div className="mt-4 space-y-3 rounded-xl border border-[#e3eae1] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] font-bold text-[#1f3b2a]">
              Configure no DNS do seu domínio:
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleVerify()}
                disabled={verifying || disabled}
                className="btn-secondary min-h-[32px] px-3 text-[11px] disabled:opacity-60"
              >
                <RefreshCw size={13} className={verifying ? "animate-spin" : ""} /> Verificar DNS
              </button>
              <a
                href={`https://${savedDomain}`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary min-h-[32px] px-3 text-[11px]"
              >
                <ExternalLink size={13} /> Abrir
              </a>
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={busy || disabled}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#f0d6c9] px-3 text-[11px] font-bold text-[#b0543c] hover:bg-[#fff7f4] disabled:opacity-60"
              >
                <Trash2 size={13} /> Remover
              </button>
            </div>
          </div>

          <div className="grid gap-2 text-[12px] sm:grid-cols-3">
            <div className="rounded-lg bg-[#f6f8f5] px-3 py-2">
              <span className="block text-[10px] font-bold uppercase text-[#7a897c]">Tipo</span>
              <strong className="text-[#1f3b2a]">{isApex ? "A" : "CNAME"}</strong>
            </div>
            <div className="rounded-lg bg-[#f6f8f5] px-3 py-2">
              <span className="block text-[10px] font-bold uppercase text-[#7a897c]">Nome / Host</span>
              <strong className="text-[#1f3b2a]">{isApex ? "@" : subLabel}</strong>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f6f8f5] px-3 py-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase text-[#7a897c]">
                  Valor / Destino
                </span>
                <strong className="block truncate text-[#1f3b2a]">
                  {isApex ? VERCEL_A_RECORD_IP : VERCEL_CNAME_TARGET}
                </strong>
              </div>
              <button
                type="button"
                aria-label="Copiar destino DNS"
                onClick={() =>
                  void copyValue("dns", isApex ? VERCEL_A_RECORD_IP : VERCEL_CNAME_TARGET)
                }
                className="rounded-md p-1.5 text-[#39885a] hover:bg-[#e8f1e6]"
              >
                {copied === "dns" ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[#7a897c]">
            Após apontar o DNS, a propagação costuma levar de 5 minutos a 24 horas. As rotas ficam
            assim: <code>/{""}</code> (cardápio), <code>/delivery</code> e <code>/mesa/1</code>.
          </p>
        </div>
      )}
    </div>
  );
}
