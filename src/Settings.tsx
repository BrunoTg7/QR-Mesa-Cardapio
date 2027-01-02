import { useState } from "react";
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  LogOut,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserRound,
  Volume2,
} from "lucide-react";
import { QrStyled } from "./QrStyled";
import CustomDomainPanel from "./CustomDomainPanel";
import PasswordFields from "./PasswordFields";
import { SoundSettingsFields } from "./SoundControls";
import { useAreaSound } from "./lib/useAreaSound";
import {
  changePassword,
  confirmMfa,
  disableMfa,
  enrollMfa,
  passwordError,
  updateAccountProfile,
} from "./lib/auth";
import type { MfaEnrollment, Restaurant } from "./lib/auth";
import {
  deleteAccount,
  slugify,
  updateRestaurantProfile,
  verifySubscription,
} from "./lib/realdata";
import { isReservedSlug, menuUrl } from "./lib/routes";
import {
  planPriceLabel,
  planStatusLabel,
  subscriptionState,
  trialDaysLeft,
  verifyTone,
} from "./lib/subscription";
import { toast } from "./lib/toast";
import { defaultQrStyle } from "./data";

type Tab = "account" | "security" | "sound" | "restaurant";

type Props = {
  email: string;
  accountLabel: string;
  userId: string;
  name: string;
  restaurant: Restaurant | null;
  canEditRestaurant: boolean;
  mfaEnabled: boolean;
  mfaFactorId: string | null;
  refreshMembership: () => void;
  // Checkout transparente (2026-10-28): os botões de plano ABREM o
  // PlanCheckoutModal no App em vez de redirecionar pro Mercado Pago.
  onCheckout: (plan: "basico" | "profissional") => void;
  onLogout: () => void;
};

const tabs: { id: Tab; label: string; icon: typeof UserRound }[] = [
  { id: "account", label: "Conta", icon: UserRound },
  { id: "security", label: "Segurança", icon: ShieldCheck },
  { id: "sound", label: "Som", icon: Volume2 },
  { id: "restaurant", label: "Restaurante", icon: Building2 },
];

export default function AccountSettings({
  email,
  accountLabel,
  userId,
  name,
  restaurant,
  canEditRestaurant,
  mfaEnabled,
  mfaFactorId,
  refreshMembership,
  onCheckout,
  onLogout,
}: Props) {
  const [tab, setTab] = useState<Tab>(restaurant ? "restaurant" : "account");
  const kitchenSound = useAreaSound("kitchen");
  const waiterSound = useAreaSound("waiter");

  const [displayName, setDisplayName] = useState(name);
  const [accountError, setAccountError] = useState("");
  const [accountSuccess, setAccountSuccess] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [securityError, setSecurityError] = useState("");
  const [securitySuccess, setSecuritySuccess] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  // A sessão pode não propagar na hora; o override cobre o intervalo.
  const [mfaOverride, setMfaOverride] = useState<boolean | null>(null);
  const [enrollFlow, setEnrollFlow] = useState<MfaEnrollment | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [mfaSuccess, setMfaSuccess] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  const mfaActive = mfaOverride ?? mfaEnabled;

  const [placeName, setPlaceName] = useState(restaurant?.name ?? "");
  const [placeSlug, setPlaceSlug] = useState(restaurant?.slug ?? "");
  const [city, setCity] = useState(restaurant?.city ?? "");
  const [restaurantError, setRestaurantError] = useState("");
  const [restaurantSuccess, setRestaurantSuccess] = useState("");
  const [savingRestaurant, setSavingRestaurant] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const shareSlug = slugify(placeSlug) || restaurant?.slug || "";
  const shareUrl = menuUrl(shareSlug);

  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2500);
    } catch {
      toast(`Copie manualmente: ${shareUrl}`, "info", 0);
    }
  };

  // Assinatura (Fase 4 da produção): mesma fonte do gate (membership), só
  // muda quem cobra - antes texto na landing, agora checkout do Mercado Pago.
  const subState = restaurant ? subscriptionState(restaurant) : null;
  // Modo consulta (spec 2026-10-18): bloqueado → aba Restaurante só leitura;
  // Conta/Segurança e o card Assinatura continuam vivos (é a saída de compra).
  const planBlocked = subState === "vencido" || subState === "suspenso";
  // Reconciliação sob demanda (spec 2026-10-17): quem já pagou e não vê o
  // efeito não precisa esperar o webhook - o clique consulta o MP agora.
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNote, setVerifyNote] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  const subSummary = (() => {
    if (!restaurant) return "";
    const endDate = restaurant.trial_ends_at
      ? new Date(restaurant.trial_ends_at).toLocaleDateString("pt-BR")
      : null;
    if (subState === "trial") {
      const days = trialDaysLeft(restaurant.trial_ends_at);
      return `Teste grátis${days === null ? "" : ` · ${Math.max(0, days)}d restantes`}${
        endDate ? ` (até ${endDate})` : ""
      }`;
    }
    // Fonte única: sem plano contratado nunca exibe "Plano Básico" (a pedido
    // do dono, 2026-10-28) - vencido/suspenso/desconhecido falam "Sem plano".
    const label = planStatusLabel(subState, restaurant.plan);
    if (subState === "ativo") return `${label} · R$ ${planPriceLabel(restaurant.plan)}/mês`;
    if (subState === "vencido")
      return `${label} · teste encerrado${endDate ? ` em ${endDate}` : ""} - assine para continuar`;
    if (subState === "suspenso") return `${label} · assinatura suspensa`;
    return label;
  })();

  // Checkout transparente (2026-10-28, pedido do dono): o botão ABRE o
  // PlanCheckoutModal no App - cartão dentro do site; Pix/boleto e o
  // fallback hospedado saem pelo onHosted do próprio modal. Erros do
  // servidor aparecem DENTRO do modal (role=alert dele), não aqui.
  const startCheckout = (chosen?: "basico" | "profissional") => {
    if (!restaurant) return;
    onCheckout(chosen ?? (restaurant.plan === "profissional" ? "profissional" : "basico"));
  };

  // Exclusão de conta (LGPD art. 18 - auditoria 2026-10-29, item D-4):
  // trava digitada "EXCLUIR" + busy (evita duplo clique) + erro com role=alert;
  // sucesso → onLogout encerra a sessão e o servidor já apagou tudo.
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const runDeleteAccount = async () => {
    if (deleteConfirm !== "EXCLUIR" || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const { error } = await deleteAccount();
      if (error) {
        setDeleteError(error);
        return;
      }
      onLogout();
    } finally {
      setDeleteBusy(false);
    }
  };

  const runVerify = async () => {
    if (!restaurant) return;
    setVerifyBusy(true);
    try {
      const result = await verifySubscription(restaurant.id);
      setVerifyNote({ message: result.message, tone: verifyTone(result.outcome) });
      refreshMembership();
    } finally {
      setVerifyBusy(false);
    }
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setAccountError("");
    setAccountSuccess("");
    setSavingAccount(true);
    try {
      const failure = await updateAccountProfile({ userId, name: displayName });
      if (failure) {
        setAccountError(failure);
        return;
      }
      setAccountSuccess("Nome atualizado.");
    } finally {
      setSavingAccount(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setSecurityError("");
    setSecuritySuccess("");
    if (!current) {
      setSecurityError("Informe a sua senha atual.");
      return;
    }
    const ruleError = passwordError(next);
    if (ruleError) {
      setSecurityError(ruleError);
      return;
    }
    if (next !== confirm) {
      setSecurityError("A confirmação não corresponde à nova senha.");
      return;
    }
    setSavingPassword(true);
    try {
      const failure = await changePassword({ currentPassword: current, newPassword: next });
      if (failure) {
        setSecurityError(failure);
        return;
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setSecuritySuccess("Senha alterada. Os outros dispositivos foram desconectados.");
    } finally {
      setSavingPassword(false);
    }
  };

  const resetMfaMessages = () => {
    setMfaError("");
    setMfaSuccess("");
  };

  const startEnroll = async () => {
    resetMfaMessages();
    setMfaBusy(true);
    try {
      const { data, error } = await enrollMfa();
      if (error || !data) {
        setMfaError(error ?? "Não foi possível iniciar a configuração.");
        return;
      }
      setEnrollFlow(data);
      setMfaCode("");
    } finally {
      setMfaBusy(false);
    }
  };

  const cancelEnroll = () => {
    // Descarta o fator não confirmado para não deixar lixo no backend.
    if (enrollFlow) void disableMfa(enrollFlow.factorId);
    setEnrollFlow(null);
    setMfaCode("");
    resetMfaMessages();
  };

  const confirmEnroll = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!enrollFlow) return;
    resetMfaMessages();
    setMfaBusy(true);
    try {
      const failure = await confirmMfa(enrollFlow.factorId, mfaCode);
      if (failure) {
        setMfaError(failure);
        return;
      }
      setEnrollFlow(null);
      setMfaCode("");
      setMfaOverride(true);
      setMfaSuccess("Verificação em duas etapas ativada nesta conta.");
    } finally {
      setMfaBusy(false);
    }
  };

  const disable = async () => {
    if (!mfaFactorId) return;
    resetMfaMessages();
    setMfaBusy(true);
    try {
      const failure = await disableMfa(mfaFactorId);
      if (failure) {
        setMfaError(failure);
        return;
      }
      setMfaOverride(false);
      setConfirmDisable(false);
      setMfaSuccess("Verificação em duas etapas desativada.");
    } finally {
      setMfaBusy(false);
    }
  };

  const saveRestaurant = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!restaurant || !canEditRestaurant || planBlocked) return;
    setRestaurantError("");
    setRestaurantSuccess("");
    const normalized = slugify(placeSlug);
    if (isReservedSlug(normalized)) {
      setRestaurantError(
        `Endereço reservado: "${normalized}". Escolha outro nome para o link público do cardápio.`,
      );
      return;
    }
    setSavingRestaurant(true);
    try {
      const failure = await updateRestaurantProfile({
        restaurantId: restaurant.id,
        name: placeName,
        slug: placeSlug,
        city,
      });
      if (failure) {
        setRestaurantError(failure);
        return;
      }
      setPlaceSlug(normalized);
      setRestaurantSuccess("Dados do restaurante atualizados.");
      refreshMembership();
    } finally {
      setSavingRestaurant(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <p className="eyebrow">CONTA</p>
      <h1 className="mt-3 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.05em] text-[#1e3d2c] sm:text-[36px]">
        Configurações
      </h1>
      <p className="mt-3 max-w-[520px] text-[13px] leading-6 text-[#617460]">
        Sua conta, sua segurança e os dados públicos do restaurante em um lugar só.
      </p>

      <nav className="mt-7 flex flex-wrap gap-2 border-b border-[#e3eadf] pb-3">
        {tabs.map((item) => {
          if (item.id === "restaurant" && !restaurant) return null;
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12px] font-bold transition ${
                active
                  ? "bg-[#204a34] text-white"
                  : "bg-white text-[#5f7466] ring-1 ring-[#e3eadf] hover:bg-[#f1f6ef]"
              }`}
            >
              <Icon size={15} /> {item.label}
            </button>
          );
        })}
      </nav>

      {tab === "account" && (
        <section className="mt-6 rounded-2xl border border-[#e3eadf] bg-white p-6">
          <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">Conta</h2>
          <form onSubmit={saveAccount} className="mt-5 max-w-[420px] space-y-1">
            <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="conta-nome">
              Nome
              <input
                id="conta-nome"
                required
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Como você quer ser chamado"
                className="input-field mt-2 w-full"
              />
            </label>

            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9aa89c]">
                  E-mail
                </dt>
                <dd className="mt-1 truncate text-[13px] font-semibold text-[#354e3b]">{email}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9aa89c]">
                  Perfil
                </dt>
                <dd className="mt-1 text-[13px] font-semibold text-[#354e3b]">{accountLabel}</dd>
              </div>
            </dl>

            {accountError && (
              <p className="mt-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
                {accountError}
              </p>
            )}
            {accountSuccess && (
              <p
                role="status"
                className="mt-4 flex items-center gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
              >
                <Check size={15} /> {accountSuccess}
              </p>
            )}

            <div className="pt-4">
              <button type="submit" disabled={savingAccount} className="btn-primary">
                {savingAccount ? "Salvando..." : "Salvar nome"}
              </button>
            </div>
          </form>
        </section>
      )}

      {tab === "account" && (
        <section className="mt-6 rounded-2xl border border-[#f0d9d3] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fff1ed] text-[#ba604d]">
              <Trash2 size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                Excluir conta
              </h2>
              <p className="text-[12px] text-[#617460]">Remoção definitiva dos seus dados</p>
            </div>
          </div>
          <p className="mt-4 max-w-[560px] text-[12.5px] leading-5 text-[#5d6f63]">
            Ao confirmar, apagamos para sempre sua conta, seu perfil e as lojas das quais você é o{" "}
            <strong>único membro</strong>: cardápio, pedidos, imagens e assinatura (cancelada no
            Mercado Pago). Lojas com outros membros ficam bloqueadas até você remover a equipe.{" "}
            <strong>Não há como desfazer.</strong>
          </p>
          {deleteError && (
            <p
              id="delete-error"
              role="alert"
              className="mt-4 max-w-[560px] rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]"
            >
              {deleteError}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label
              className="block text-[12px] font-bold text-[#354e3b]"
              htmlFor="confirmar-exclusao"
            >
              Digite EXCLUIR para liberar
              <input
                id="confirmar-exclusao"
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                placeholder="EXCLUIR"
                autoComplete="off"
                aria-invalid={deleteError ? true : undefined}
                aria-describedby={deleteError ? "delete-error" : undefined}
                className="input-field mt-2 w-48"
              />
            </label>
            <button
              type="button"
              onClick={runDeleteAccount}
              disabled={deleteConfirm !== "EXCLUIR" || deleteBusy}
              className="mt-5 rounded-lg bg-[#c8443a] px-4 py-2.5 text-[13px] font-bold text-white transition-colors hover:bg-[#b03a31] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleteBusy ? "Excluindo..." : "Excluir minha conta"}
            </button>
          </div>
        </section>
      )}

      {tab === "account" && restaurant && (
        <section className="mt-6 rounded-2xl border border-[#e3eadf] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf7e9] text-[#3e774a]">
              <CreditCard size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                Assinatura
              </h2>
              <p className="text-[12px] text-[#617460]">{subSummary}</p>
            </div>
          </div>

          {verifyNote && (
            <p
              role="status"
              className={`mt-4 max-w-[420px] rounded-lg px-3 py-2 text-[12px] ${
                verifyNote.tone === "success"
                  ? "bg-[#edf7e9] text-[#3e774a]"
                  : "bg-[#fff1ed] text-[#ba604d]"
              }`}
            >
              {verifyNote.message}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {subState === "ativo" ? (
              <div className="w-full space-y-3">
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] font-semibold text-[#3e774a]"
                >
                  <Check size={15} /> Assinatura ativa — renovação mensal de R${" "}
                  {planPriceLabel(restaurant.plan)}.
                </p>
                <div className="rounded-xl border border-[#e3eadf] bg-[#fafbf9] p-3.5 text-[12px] leading-5 text-[#546858]">
                  <p>
                    <strong>Direito de arrependimento (CDC, art. 49):</strong> em até 7 dias após a
                    contratação, você pode solicitar o cancelamento com reembolso integral. Após
                    esse prazo, o cancelamento interrompe a próxima renovação mensal.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-3">
                    <a
                      href={`mailto:${import.meta.env.VITE_COMPANY_EMAIL || "suporte@qrmesacardapio.com.br"}?subject=${encodeURIComponent(`Solicitação de cancelamento de plano — ${restaurant.name}`)}&body=${encodeURIComponent(`Olá, solicito o cancelamento/anulação do plano.\n\nRestaurante: ${restaurant.name}\nID: ${restaurant.id}\nE-mail da conta: ${email}\nMotivo (opcional): `)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#f0d6c9] bg-white px-3 py-1.5 text-[12px] font-bold text-[#b0543c] hover:bg-[#fff7f4]"
                    >
                      Solicitar cancelamento / reembolso
                    </a>
                    <a
                      href="/reembolso"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12px] font-semibold text-[#3e774a] underline"
                    >
                      Ver política de reembolso
                    </a>
                  </div>
                </div>
              </div>
            ) : canEditRestaurant ? (
              <>
                <button onClick={() => startCheckout()} className="btn-primary">
                  Assinar por R$ {planPriceLabel(restaurant.plan)}/mês
                </button>
                <button
                  onClick={() =>
                    startCheckout(restaurant.plan === "profissional" ? "basico" : "profissional")
                  }
                  className="btn-secondary"
                >
                  {restaurant.plan === "profissional" ? "Básico" : "Profissional"} por R${" "}
                  {planPriceLabel(restaurant.plan === "profissional" ? "basico" : "profissional")}
                  /mês
                </button>
              </>
            ) : (
              <p className="text-[12px] text-[#617460]">
                Somente o dono do restaurante pode assinar o plano.
              </p>
            )}
            <button
              onClick={() => window.open("/planos", "_blank")}
              className="text-[12px] font-semibold text-[#3e774a] underline"
            >
              Ver planos
            </button>
            {subState !== "ativo" && (
              <button onClick={runVerify} disabled={verifyBusy} className="btn-secondary">
                {verifyBusy ? "Verificando..." : "Verificar pagamento"}
              </button>
            )}
          </div>
        </section>
      )}

      {tab === "sound" && (
        <section className="mt-6 rounded-2xl border border-[#e3eadf] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf7e9] text-[#3e774a]">
              <Volume2 size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                Alertas sonoros
              </h2>
              <p className="text-[12px] text-[#617460]">Som e volume neste dispositivo</p>
            </div>
          </div>
          <p className="mt-4 max-w-[600px] text-[12px] leading-5 text-[#5d6f63]">
            Escolha se o painel apita quando houver novidade neste navegador e qual o volume dos
            avisos. As preferências ficam salvas neste dispositivo e podem ser ajustadas a qualquer
            momento pelo ícone de som no topo de cada tela.
          </p>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div
              role="group"
              aria-label="Cozinha (KDS)"
              className="rounded-xl border border-[#e3eadf] bg-white p-4"
            >
              <h3 className="text-[13px] font-extrabold text-[#1e3d2c]">Cozinha (KDS)</h3>
              <p className="mt-1 text-[11px] leading-5 text-[#617460]">
                Apita quando entra um pedido novo.
              </p>
              <div className="mt-3">
                <SoundSettingsFields
                  on={kitchenSound.prefs.on}
                  volume={kitchenSound.prefs.volume}
                  onToggle={() => void kitchenSound.toggle()}
                  onVolume={kitchenSound.setVolume}
                  onTest={() => void kitchenSound.test()}
                />
              </div>
            </div>

            <div
              role="group"
              aria-label="Chamadas de garçom"
              className="rounded-xl border border-[#e3eadf] bg-white p-4"
            >
              <h3 className="text-[13px] font-extrabold text-[#1e3d2c]">Chamadas de garçom</h3>
              <p className="mt-1 text-[11px] leading-5 text-[#617460]">
                Apita quando um cliente chama o garçom ou pede a conta.
              </p>
              <div className="mt-3">
                <SoundSettingsFields
                  on={waiterSound.prefs.on}
                  volume={waiterSound.prefs.volume}
                  onToggle={() => void waiterSound.toggle()}
                  onVolume={waiterSound.setVolume}
                  onTest={() => void waiterSound.test()}
                />
              </div>
            </div>
          </div>

          <p className="mt-4 text-[11px] leading-5 text-[#8c968e]">
            A TV de pedidos fica em outra tela: o som dela é ajustado pelo próprio ícone de som no
            cabeçalho da TV.
          </p>
        </section>
      )}

      {tab === "security" && (
        <section className="mt-6 rounded-2xl border border-[#e3eadf] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf7e9] text-[#3e774a]">
              <ShieldCheck size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                Segurança
              </h2>
              <p className="text-[12px] text-[#617460]">Alterar a senha de acesso</p>
            </div>
          </div>

          <form onSubmit={submitPassword} className="mt-6 max-w-[420px] space-y-1">
            <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="senha-atual">
              Senha atual
              <input
                id="senha-atual"
                required
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                placeholder="Sua senha de hoje"
                className="input-field mt-2 w-full"
              />
            </label>

            <PasswordFields label="Nova senha" value={next} onChange={setNext} />

            <PasswordFields
              label="Confirmar nova senha"
              value={confirm}
              onChange={setConfirm}
              placeholder="Repita a nova senha"
            />
            {confirm && confirm !== next && (
              <p className="text-[11px] font-semibold text-[#ba604d]">
                A confirmação não corresponde à nova senha.
              </p>
            )}

            {securityError && (
              <p className="rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
                {securityError}
              </p>
            )}
            {securitySuccess && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
              >
                <Check size={15} /> {securitySuccess}
              </p>
            )}

            <div className="pt-3">
              <button type="submit" disabled={savingPassword} className="btn-primary">
                {savingPassword ? "Salvando..." : "Salvar nova senha"}
              </button>
            </div>
            <p className="pt-2 text-[11px] leading-5 text-[#97a398]">
              Ao salvar, as outras sessões abertas nesta conta são desconectadas.
            </p>
          </form>

          <div className="mt-7 border-t border-[#e8ece5] pt-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf7e9] text-[#3e774a]">
                <Smartphone size={18} />
              </span>
              <div className="flex-1">
                <h3 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                  Verificação em duas etapas
                </h3>
                <p className="text-[12px] text-[#617460]">
                  {mfaActive
                    ? "Ativa nesta conta"
                    : "Um código do aplicativo autenticador na hora de entrar"}
                </p>
              </div>
              {mfaActive && !enrollFlow && (
                <span className="rounded-full bg-[#edf7e9] px-3 py-1 text-[11px] font-bold text-[#3e774a]">
                  Ativa
                </span>
              )}
            </div>

            {mfaError && (
              <p className="mt-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
                {mfaError}
              </p>
            )}
            {mfaSuccess && (
              <p
                role="status"
                className="mt-4 flex items-center gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
              >
                <Check size={15} /> {mfaSuccess}
              </p>
            )}

            {enrollFlow ? (
              <form onSubmit={confirmEnroll} className="mt-5 max-w-[480px]">
                <p className="text-[12px] leading-6 text-[#5f7466]">
                  1. Abra o Google Authenticator, Authy, 1Password ou outro app compatível.
                  <br />
                  2. Leia o QR Code abaixo ou digite a chave manualmente.
                  <br />
                  3. Confirme com o código de 6 dígitos exibido pelo app.
                </p>

                <div className="mt-4 flex flex-wrap items-start gap-5">
                  <div className="rounded-xl border border-[#e3eadf] bg-white p-3">
                    <QrStyled value={enrollFlow.uri} size={164} style={defaultQrStyle} />
                  </div>
                  <div className="min-w-[190px] flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9aa89c]">
                      Chave manual
                    </p>
                    <p className="mt-1 break-all font-['Manrope'] text-[13px] font-bold tracking-[0.06em] text-[#354e3b]">
                      {enrollFlow.secret}
                    </p>
                    <p className="mt-3 text-[11px] leading-5 text-[#97a398]">
                      Guarde esta chave: é ela que permite configurar outro app se o celular for
                      perdido.
                    </p>
                  </div>
                </div>

                <label
                  className="mt-5 block max-w-[260px] text-[12px] font-bold text-[#354e3b]"
                  htmlFor="mfa-setup-code"
                >
                  Código de confirmação
                  <input
                    id="mfa-setup-code"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="input-field mt-2 w-full text-center font-['Manrope'] text-[20px] font-bold tracking-[0.3em]"
                  />
                </label>

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="submit"
                    disabled={mfaBusy || mfaCode.length !== 6}
                    className="btn-primary"
                  >
                    {mfaBusy ? "Confirmando..." : "Confirmar ativação"}
                  </button>
                  <button type="button" onClick={cancelEnroll} className="btn-secondary">
                    Cancelar
                  </button>
                </div>
              </form>
            ) : mfaActive ? (
              <div className="mt-4 max-w-[480px]">
                {!confirmDisable ? (
                  <button onClick={() => setConfirmDisable(true)} className="btn-secondary">
                    Desativar verificação em duas etapas
                  </button>
                ) : (
                  <div className="rounded-xl border border-[#f3d9d2] bg-[#fff7f5] p-4">
                    <p className="text-[12px] leading-6 text-[#8c5c4f]">
                      Sem o aplicativo autenticador você não conseguirá entrar de novo. Confirma a
                      desativação?
                    </p>
                    <div className="mt-3 flex flex-wrap gap-3">
                      <button onClick={disable} disabled={mfaBusy} className="btn-primary">
                        {mfaBusy ? "Desativando..." : "Sim, desativar"}
                      </button>
                      <button onClick={() => setConfirmDisable(false)} className="btn-secondary">
                        Manter ativa
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 max-w-[480px]">
                <p className="text-[12px] leading-6 text-[#5f7466]">
                  Na hora de entrar, além da senha, você informa um código de 6 dígitos do seu
                  aplicativo autenticador. Quem tiver sua senha não entra sem o celular.
                </p>
                <button onClick={startEnroll} disabled={mfaBusy} className="btn-primary mt-4">
                  {mfaBusy ? "Preparando..." : "Ativar verificação em duas etapas"}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {tab === "restaurant" && restaurant && (
        <section className="mt-6 rounded-2xl border border-[#e3eadf] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf7e9] text-[#3e774a]">
              <Building2 size={18} />
            </span>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                Restaurante
              </h2>
              <p className="text-[12px] text-[#617460]">
                {planBlocked
                  ? "Assinatura bloqueada - assine para religar e editar"
                  : canEditRestaurant
                    ? "Aparece no cardápio e no QR Code da mesa"
                    : "Somente o dono pode editar estes dados"}
              </p>
            </div>
          </div>

          {planBlocked && (
            <p className="mt-4 max-w-[460px] rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
              Os dados do restaurante ficaram em consulta. Use o banner no topo para assinar e
              religar a edição.
            </p>
          )}

          <form onSubmit={saveRestaurant} className="mt-5 max-w-[460px] space-y-1">
            <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="rest-nome">
              Nome do restaurante
              <input
                id="rest-nome"
                required
                disabled={!canEditRestaurant || planBlocked}
                value={placeName}
                onChange={(event) => setPlaceName(event.target.value)}
                placeholder="Casa do Pátio"
                className="input-field mt-2 w-full"
              />
            </label>

            <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="rest-slug">
              Endereço do cardápio
              <input
                id="rest-slug"
                required
                disabled={!canEditRestaurant || planBlocked}
                value={placeSlug}
                onChange={(event) => setPlaceSlug(event.target.value)}
                placeholder="casa-do-patio"
                className="input-field mt-2 w-full"
              />
            </label>
            <p className="text-[11px] leading-5 text-[#97a398]">
              Link público do cardápio: /{slugify(placeSlug) || "—"}
            </p>

            <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="rest-cidade">
              Cidade
              <input
                id="rest-cidade"
                disabled={!canEditRestaurant || planBlocked}
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder="São Paulo"
                className="input-field mt-2 w-full"
              />
            </label>

            {restaurantError && (
              <p className="mt-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
                {restaurantError}
              </p>
            )}
            {restaurantSuccess && (
              <p
                role="status"
                className="mt-4 flex items-center gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
              >
                <Check size={15} /> {restaurantSuccess}
              </p>
            )}

            {canEditRestaurant && !planBlocked && (
              <div className="pt-4">
                <button type="submit" disabled={savingRestaurant} className="btn-primary">
                  {savingRestaurant ? "Salvando..." : "Salvar restaurante"}
                </button>
              </div>
            )}
          </form>

          {restaurant && shareSlug && (
            <div className="mt-6 max-w-[460px] rounded-xl border border-[#e6ebe4] bg-[#fbfcfa] p-4">
              <p className="text-[12px] font-bold text-[#354e3b]">Compartilhar cardápio</p>
              <p className="mt-1 text-[11px] leading-5 text-[#97a398]">
                É este endereço que o cliente abre - pelo celular ou pelo QR da mesa.
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#e3e9e1] bg-white p-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#3d5744]">
                  {shareUrl}
                </span>
                <button
                  type="button"
                  onClick={copyShareUrl}
                  className="btn-primary min-h-[34px] shrink-0 px-3 text-[11px]"
                >
                  {shareCopied ? <Check size={14} /> : <Copy size={14} />}{" "}
                  {shareCopied ? "Copiado!" : "Copiar"}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Cardápio: ${shareUrl}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary min-h-[34px] px-3 text-[11px]"
                >
                  <Share2 size={14} /> WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => window.open(shareUrl, "_blank", "noopener")}
                  className="btn-secondary min-h-[34px] px-3 text-[11px]"
                >
                  <ExternalLink size={14} /> Abrir cardápio
                </button>
              </div>
            </div>
          )}
          <CustomDomainPanel restaurantId={restaurant.id} disabled={!canEditRestaurant} />
        </section>
      )}

      <button
        onClick={onLogout}
        className="mt-6 flex items-center gap-2 text-[12px] font-semibold text-[#7f8f82] hover:text-[#ba604d]"
      >
        <LogOut size={15} /> Sair da conta
      </button>
    </div>
  );
}
