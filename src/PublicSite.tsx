import {
  ArrowRight,
  ArrowUpRight,
  AtSign,
  Building2,
  Check,
  CheckCircle,
  CheckCircle2,
  ChefHat,
  Clock3,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Mail,
  MapPin,
  Menu,
  Music2,
  Package,
  Phone,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  money,
  type CatalogExtra,
  type OrderItem,
  type Product
} from "./data";
import Legal, { COMPANY_INFO, hasCompanyInfo } from "./LegalPages";
import {
  clearUrlHash,
  passwordError,
  readRecoveryHash,
  requestPasswordReset,
  setUserPassword,
  signOut,
  type AuthApi,
  type Restaurant,
} from "./lib/auth";
import {
  addDeliveryItem,
  changeDeliveryQuantity,
  clearDeliveryCart,
  deliveryCartCount,
  deliveryCartTotal,
  loadDeliveryCart,
  removeDeliveryItem,
  saveDeliveryCart,
  type DeliveryCartItem,
} from "./lib/deliveryCart";
import { usePublicMenu, useSession } from "./lib/hooks";
import { PLAN_MATRIX, planFeatureLabels } from "./lib/planMatrix";
import { fullDisplayAddress, socialLinksForDisplay } from "./lib/profile";
import { verifySubscription } from "./lib/realdata";
import {
  deliveryPath,
  deliveryTrackPath,
  DEMO_SLUG,
  parsePublicRoute,
  tableListPath,
  tableQrPath,
} from "./lib/routes";
import { isOpenNow } from "./lib/schedule";
import { usePageMeta } from "./lib/seo";
import { verifyMessage, verifyTone, type VerifyOutcome } from "./lib/subscription";
import {
  contrastInk,
  DEFAULT_THEME,
  fontLinkHref,
  themeVars,
  type ThemeSettings,
} from "./lib/theme";
import PasswordFields from "./PasswordFields";
import Price from "./Price";
import Reveal from "./Reveal";
import {
  ReelsFeedModal,
  SocialProductCard,
  useSocialMenuData
} from "./SocialProductCard";

const SOCIAL_ICONS = {
  instagram: AtSign,
  facebook: Globe,
  tiktok: Music2,
  youtube: Play,
} as const;

// Compra pela landing (2026-10-18; checkout transparente 2026-10-23):
// presente só com sessão no App. Com `canAssinar` (dono e assinatura não
// ativa) os cards de preço viram "Assinar" e ABREM o PlanCheckoutModal
// (renderizado pelo App - cartão transparente; Pix/boleto vira redirect);
// sem permissão levam ao painel, e o visitante anônimo (purchase nulo)
// continua no "Começar teste gratuito".
export type LandingPurchase = {
  canAssinar: boolean;
  /** Loja do dono logado - o modal usa para assinar no Mercado Pago. */
  restaurantId: string;
  /** Abre o modal (retorna null) ou devolve o erro para o alerta do card. */
  onSubscribe: (plan: "basico" | "profissional") => Promise<string | null>;
  /** Recarrega a membership da landing após a assinatura (religa sem reload). */
  onVerified: () => void;
};

interface Props {
  path: string;
  go: (path: string) => void;
  products: Product[];
  authApi: AuthApi;
  purchase?: LandingPurchase | null;
}
interface BrandProps {
  go: Props["go"];
  light?: boolean;
}
interface PlansProps {
  go: Props["go"];
  compact?: boolean;
  purchase?: Props["purchase"];
}
type MenuProps = Pick<Props, "go" | "products">;
const photo = "/images/restaurant.webp";
const menuPath = `/${DEMO_SLUG}`;
type LandingPlan = {
  id: "basico" | "profissional";
  name: string;
  price: string;
  description: string;
  features: string[];
  featured: boolean;
};

const plans: LandingPlan[] = [
  {
    id: "basico",
    name: "Básico",
    price: "49,90",
    description: "O essencial para atender melhor, sem limite de comandas.",
    // A lista vem da matriz oficial (lib/planMatrix.ts) - o marketing não
    // pode prometer (ou esconder) nada diferente do que o código libera.
    features: planFeatureLabels("basico"),
    featured: false,
  },
  {
    id: "profissional",
    name: "Profissional",
    price: "89,90",
    description: "Mais controle para quem quer ir além.",
    features: planFeatureLabels("profissional"),
    featured: true,
  },
];

function Brand({ go, light = false }: BrandProps) {
  return (
    <button
      onClick={() => go("/")}
      aria-label="QR Mesa Cardápio, voltar para a página inicial"
      className="flex shrink-0 items-center gap-2.5 text-left"
    >
      <img
        src="/images/logo.webp"
        alt=""
        aria-hidden="true"
        className="h-14 w-14 shrink-0 object-contain "
      />
      <span
        className={`whitespace-nowrap text-[20px] font-extrabold leading-none tracking-[-0.05em] sm:text-[20px] ${
          light ? "text-white" : "text-[#1e4433]"
        }`}
      >
        QR Mesa <span className="text-[#9ccb5a]">Cardápio</span>
      </span>
    </button>
  );
}

export function Plans({ go, compact = false, purchase }: PlansProps) {
  // Checkout por card (2026-10-18): um clique em voo trava os dois cards -
  // o redirect do init_point do MP acontece em ms; erro fica visível sob o
  // card clicado até o próximo clique.
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<{ plan: string; message: string } | null>(
    null,
  );
  const subscribe = async (plan: LandingPlan) => {
    if (!purchase?.canAssinar || busyPlan) return;
    setBusyPlan(plan.name);
    setCheckoutError(null);
    try {
      const message = await purchase.onSubscribe(plan.id);
      if (message) setCheckoutError({ plan: plan.name, message });
    } finally {
      setBusyPlan(null);
    }
  };
  const onCardClick = (plan: LandingPlan) => {
    if (purchase?.canAssinar) return void subscribe(plan);
    if (purchase) return void go("/app/cardapio");
    return void go(`/cadastro?plano=${plan.id}`);
  };
  return (
    <section className={`${compact ? "py-20" : "pb-24 pt-10"} bg-[#f8f8f5]`}>
      <div className="mx-auto px-5 md:px-8">
        <div className="mb-10 text-center">
          <span className="eyebrow">SIMPLES E TRANSPARENTE</span>
          <h2 className="mt-3 font-['Manrope'] text-[32px] font-extrabold tracking-[-0.06em] text-[#1d3829] md:text-[43px]">
            Um plano para cada momento.
          </h2>
          <p className="mx-auto mt-3 max-w-[520px] text-[14px] leading-6 text-[#819086]">
            Sem comissão sobre seus pedidos. Você cresce, a gente cresce junto.
          </p>
        </div>
        <div className="mx-auto grid max-w-[860px] gap-5 md:grid-cols-2">
          {plans.map((plan, index) => (
            <Reveal key={plan.name} delay={index * 110}>
              <div
                className={`relative flex h-full flex-col rounded-[22px] border p-7 transition-all duration-300 sm:p-9 ${
                  plan.featured
                    ? "border-[#244b36] bg-[#1e4433] text-white shadow-[0_28px_60px_rgba(24,52,45,0.30)] hover:-translate-y-1.5 hover:shadow-[0_38px_80px_rgba(24,52,45,0.38)]"
                    : "border-[#e3e9df] bg-white text-[#253b2d] shadow-[0_10px_28px_rgba(24,52,45,0.08)] hover:-translate-y-1 hover:shadow-[0_22px_48px_rgba(24,52,45,0.14)]"
                }`}
              >
                {plan.featured && (
                  <span className="absolute -top-3 right-7 rounded-full bg-[#c8f179] px-4 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#23422e]">
                    Mais escolhido
                  </span>
                )}
                <p className="text-[15px] font-bold">{plan.name}</p>
                <p
                  className={`mt-2 text-[12px] ${plan.featured ? "text-white/80" : "text-[#55715a]"}`}
                >
                  {plan.description}
                </p>
                <div className="mt-7 flex items-end gap-1">
                  <span className="mb-2 text-[16px] font-bold">R$</span>
                  <span className="font-['Manrope'] text-[48px] font-extrabold leading-none tracking-[-0.07em]">
                    {plan.price}
                  </span>
                  <span
                    className={`mb-1.5 text-[13px] ${
                      plan.featured ? "text-white/80" : "text-[#55715a]"
                    }`}
                  >
                    /mês
                  </span>
                </div>
                <p
                  className={`mt-2 text-[11px] ${
                    plan.featured ? "text-[#d7eca7]" : "text-[#496945]"
                  }`}
                >
                  Teste grátis por 7 dias
                </p>
                <div className={`my-7 h-px ${plan.featured ? "bg-white/15" : "bg-[#ebefe8]"}`} />
                <div className="flex-1 space-y-4">
                  {plan.features.map((feature) => (
                    <div key={feature} className="flex items-start gap-3 text-[12px]">
                      <span
                        className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full ${
                          plan.featured
                            ? "bg-[#c8f179] text-[#1e4433]"
                            : "bg-[#e9f4e3] text-[#4a8653]"
                        }`}
                      >
                        <Check size={11} strokeWidth={3} />
                      </span>
                      <span className={plan.featured ? "text-white/85" : "text-[#647469]"}>
                        {feature}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => onCardClick(plan)}
                  disabled={busyPlan !== null}
                  className={`mt-9 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-[12px] font-bold transition-colors disabled:opacity-70 ${
                    plan.featured
                      ? "bg-[#c8f179] text-[#1e4433] hover:bg-[#d9f89f]"
                      : "bg-[#eaf3e4] text-[#245037] hover:bg-[#dbeed2]"
                  }`}
                >
                  {purchase?.canAssinar ? (
                    busyPlan === plan.name ? (
                      "Abrindo checkout..."
                    ) : (
                      `Assinar por R$ ${plan.price}/mês`
                    )
                  ) : purchase ? (
                    "Ir para o painel"
                  ) : (
                    <>
                      Começar teste gratuito <ArrowRight size={16} />
                    </>
                  )}
                </button>
                {checkoutError?.plan === plan.name && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-[#f0d6c9] bg-[#fff1ed] px-3 py-2 text-center text-[12px] font-semibold text-[#ba604d]"
                  >
                    {checkoutError.message}
                  </p>
                )}
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-7 text-center text-[11px] text-[#9aa59a]">
          Sem cartão de crédito para começar. Cancele quando quiser.
        </p>

        {/* MATRIZ DE RECURSOS (D5) - a mesma que o painel valida no servidor */}
        <Reveal className="mx-auto mt-14 max-w-[860px]">
          <div className="overflow-hidden rounded-[22px] border border-[#e3e9df] bg-white">
            <div className="border-b border-[#edf1ea] px-6 py-5">
              <span className="eyebrow">COMPARE OS PLANOS</span>
              <h3 className="mt-2 font-['Manrope'] text-[22px] font-extrabold tracking-[-0.05em] text-[#1d3829]">
                O que cada plano libera
              </h3>
              <p className="mt-1.5 text-[12px] leading-5 text-[#819086]">
                TV, chamar garçom, delivery e adicionais já vêm em todos os planos. O pedido feito
                pelo garçom é do Plano Profissional.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#edf1ea] text-[11px] uppercase tracking-wider text-[#8d9a8e]">
                    <th scope="col" className="px-6 py-3 font-bold">
                      Recurso
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Básico
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Profissional
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {PLAN_MATRIX.map((row) => (
                    <tr key={row.id} className="border-b border-[#f3f6f1] last:border-0">
                      <th scope="row" className="px-6 py-3 text-[12px] font-medium text-[#415143]">
                        {row.label}
                      </th>
                      <td className="px-4 py-3 text-[12px] font-semibold text-[#647469]">
                        {row.basico}
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold text-[#245037]">
                        {row.profissional}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Home({ go, products, purchase }: MenuProps & Pick<Props, "purchase">) {
  // Reels: autoplay mudo em loop, pausado para quem pediu menos movimento.
  // O navegador bloqueia autoplay COM som, então ele nasce mudo e o botão de
  // volume libera o áudio a partir de um clique (gesto do usuário).
  const reelRef = useRef<HTMLVideoElement>(null);
  const [reelMuted, setReelMuted] = useState(true);
  useEffect(() => {
    const video = reelRef.current;
    if (!video) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      video.pause();
      video.removeAttribute("autoplay");
    }
  }, []);
  return (
    <>
      <section className="relative overflow-hidden bg-[#17382a] text-white">
        <div className="pointer-events-none absolute -left-32 bottom-0 h-96 w-96 rounded-full border-[75px] border-white/[0.025]" />
        <div className="mx-auto grid min-h-[610px] items-center gap-12 px-5 pb-16 pt-16 md:px-8 lg:grid-cols-[0.92fr_1.08fr] lg:pb-24 lg:pt-20">
          <Reveal className="relative z-10 max-w-[590px]">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#c8f179]/25 bg-[#c8f179]/10 px-3.5 py-2 text-[11px] font-bold text-[#d5f1ac]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#c8f179]" /> O futuro do atendimento já
              chegou
            </span>
            <h1 className="mt-7 font-['Manrope'] text-[43px] font-extrabold leading-[1.12] tracking-[-0.065em] sm:text-[58px] lg:text-[64px]">
              Seu restaurante mais ágil. Seus clientes mais{" "}
              <span className="text-[#c8f179]">felizes.</span>
            </h1>
            <p className="mt-6 max-w-[480px] text-[15px] leading-[1.8] text-white/85">
              Cardápio por QR Code, pedidos direto para a cozinha e uma comanda compartilhada que
              todo mundo entende. Simples assim.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <button
                onClick={() => go("/cadastro")}
                className="flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-extrabold text-[#1e4433] transition-transform hover:-translate-y-0.5 hover:bg-[#dbf8ad]"
              >
                Testar grátis por 7 dias <ArrowRight size={17} />
              </button>
              <button
                onClick={() => go(menuPath)}
                className="flex items-center gap-2 rounded-xl border border-white/30 px-6 py-4 text-[13px] font-bold text-white hover:bg-white/10"
              >
                Ver cardápio demo <ArrowUpRight size={16} />
              </button>
            </div>
            <p className="mt-5 flex items-center gap-2 text-[11px] text-white/80">
              <Check size={14} className="text-[#c8f179]" /> Sem cartão de crédito{" "}
              <span className="mx-1">·</span> Sem taxa por pedido
            </p>
          </Reveal>
          <Reveal delay={160} className="relative mx-auto w-full max-w-[610px]">
            <div className="relative h-[390px] overflow-hidden rounded-[28px] border border-white/10 bg-[#29543b] shadow-[0_35px_90px_rgba(0,0,0,0.25)] sm:h-[490px]">
              <img
                src={photo}
                alt="Ambiente acolhedor de restaurante"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#122e21]/55 via-transparent to-transparent" />
              <div className="absolute bottom-6 left-6 rounded-xl border border-white/25 bg-white/15 px-4 py-3 text-white backdrop-blur-lg">
                <p className="text-[10px] uppercase tracking-widest text-white/70">Casa do Pátio</p>
                <p className="mt-1 text-[15px] font-bold">Bons momentos começam aqui.</p>
              </div>
            </div>
            <div className="absolute -bottom-7 -right-2 flex items-center gap-3 rounded-2xl bg-white p-4 text-[#253a2d] shadow-[0_18px_40px_rgba(0,0,0,0.2)] sm:-right-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf5e5] text-[#447c4a]">
                <Check size={19} />
              </span>
              <div>
                <p className="text-[12px] font-bold">Pedido recebido!</p>
                <p className="mt-0.5 text-[10px] text-[#55715a]">Mesa 04 · enviado à cozinha</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <div className="border-b border-[#e8ede5] bg-white">
        <div className="mx-auto grid gap-5 px-5 py-8 text-center sm:grid-cols-3 md:px-8">
          <Reveal>
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">Zero</p>
            <p className="text-[11px] text-[#55715a]">downloads para seus clientes</p>
          </Reveal>
          <Reveal delay={90} className="border-[#e9eee7] sm:border-x">
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">Por mesa</p>
            <p className="text-[11px] text-[#55715a]">comanda organizada e compartilhada</p>
          </Reveal>
          <Reveal delay={180}>
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">0%</p>
            <p className="text-[11px] text-[#55715a]">comissão sobre os pedidos</p>
          </Reveal>
        </div>
      </div>
      <section className="mx-auto px-5 py-20 md:px-8">
        <Reveal className="mb-11 max-w-[620px]">
          <span className="eyebrow">DO QR À CONTA FECHADA</span>
          <h2 className="mt-3 font-['Manrope'] text-[32px] font-extrabold leading-tight tracking-[-0.06em] text-[#1f3b2a] md:text-[43px]">
            O jeito mais leve de fazer tudo acontecer.
          </h2>
          <p className="mt-3 text-[14px] leading-7 text-[#55715a]">
            Mais autonomia para os clientes. Mais ritmo para a equipe. Mais controle para você.
          </p>
        </Reveal>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              icon: QrCode,
              number: "01",
              title: "Aponte e descubra",
              body: "Um QR Code por mesa abre seu cardápio no celular. Sem instalar nada, sem cadastro demorado.",
            },
            {
              icon: ChefHatIcon,
              number: "02",
              title: "Peça sem esperar",
              body: "O pedido vai direto para a cozinha, com adicionais e observações do jeito certo.",
            },
            {
              icon: Users,
              number: "03",
              title: "Divida sem complicar",
              body: "Cada pessoa acompanha sua parte da comanda; o caixa fecha a conta com tranquilidade.",
            },
          ].map((step, index) => (
            <Reveal key={step.number} delay={index * 100}>
              <div className="h-full rounded-2xl border border-[#e6ebe3] bg-white p-7">
                <div className="flex items-start justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#edf5e8] text-[#41704a]">
                    <step.icon size={22} />
                  </span>
                  <span className="text-[12px] font-extrabold text-[#55715a]">{step.number}</span>
                </div>
                <h3 className="mt-7 text-[17px] font-bold tracking-tight text-[#294332]">
                  {step.title}
                </h3>
                <p className="mt-3 text-[12px] leading-6 text-[#55715a]">{step.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
      <section className="bg-[#edf3e9] py-16">
        <div className="mx-auto flex flex-col items-center gap-8 px-5 md:flex-row md:justify-between md:px-8">
          <Reveal>
            <span className="eyebrow">VEJA DE PERTO</span>
            <h2 className="mt-2 max-w-[500px] font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.05em] text-[#20402d]">
              Uma experiência que dá vontade de pedir de novo.
            </h2>
            <p className="mt-3 text-[13px] text-[#718475]">
              Conheça o cardápio público da Casa do Pátio.
            </p>
            <button onClick={() => go(menuPath)} className="btn-primary mt-6">
              Explorar cardápio <ArrowRight size={16} />
            </button>
          </Reveal>
          <Reveal delay={140} className="flex gap-3">
            {products.slice(0, 2).map((product) => (
              <img
                key={product.id}
                src={product.image}
                alt={product.name}
                className="h-36 w-32 rounded-2xl object-cover shadow-lg sm:h-44 sm:w-40"
              />
            ))}
          </Reveal>
        </div>
      </section>
      {/* VÍDEO (Reels) - entre a demonstração e os planos */}
      <section className="overflow-hidden bg-[#17382a] px-5 py-20 text-white md:px-8">
        <div className="mx-auto grid max-w-[1080px] items-center gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <Reveal>
            <p className="text-[11px] font-bold tracking-[0.18em] text-[#c8f179]">VEJA EM AÇÃO</p>
            <h2 className="mt-4 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.055em] md:text-[38px]">
              O QR Mesa Cardápio em poucos segundos.
            </h2>
            <p className="mt-4 max-w-[430px] text-[13px] leading-7 text-white/80">
              Do escaneamento do QR Code à conta fechada: veja como funciona na mesa, do pedido
              direto para a cozinha até a comanda compartilhada.
            </p>
            <button
              onClick={() => go("/cadastro")}
              className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-extrabold text-[#1e4433] transition-transform hover:-translate-y-0.5 hover:bg-[#dbf8ad]"
            >
              Começar teste gratuito <ArrowRight size={16} />
            </button>
          </Reveal>
          <Reveal delay={150}>
            <div className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0f2519] shadow-[0_35px_90px_rgba(0,0,0,0.45)]">
              <video
                ref={reelRef}
                autoPlay
                muted={reelMuted}
                loop
                playsInline
                preload="metadata"
                src="/QR Mesa Cardapio - Site.mp4"
                aria-label="Vídeo mostrando o QR Mesa Cardápio em uso no restaurante"
                className="aspect-video w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 rounded-[28px] ring-1 ring-inset ring-white/15" />
              <div className="absolute left-5 top-5 flex items-center gap-2 rounded-full bg-black/45 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-widest text-white/90 backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-[#c8f179]" /> Reels
              </div>
              <button
                type="button"
                onClick={() => setReelMuted((muted) => !muted)}
                aria-label={reelMuted ? "Ativar som do vídeo" : "Desativar som do vídeo"}
                aria-pressed={!reelMuted}
                className="absolute right-5 top-5 flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/70 focus-visible:bg-black/70"
              >
                {reelMuted ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
            </div>
          </Reveal>
        </div>
      </section>
      <Plans go={go} purchase={purchase} compact />
      <section className="bg-[#142f23] px-5 py-20 text-center text-white">
        <Reveal>
          <p className="text-[11px] font-bold tracking-[0.18em] text-[#c8f179]">
            PRONTO PARA COMEÇAR?
          </p>
          <h2 className="mx-auto mt-4 max-w-[650px] font-['Manrope'] text-[34px] font-extrabold leading-tight tracking-[-0.055em] md:text-[46px]">
            Mais tempo para cuidar do que realmente importa.
          </h2>
          <p className="mt-4 text-[13px] text-white/80">
            Comece a transformar a experiência do seu restaurante hoje.
          </p>
          <button
            onClick={() => go("/cadastro")}
            className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-bold text-[#1e4433] hover:bg-[#d8f8a0]"
          >
            Criar conta gratuita <ArrowRight size={16} />
          </button>
        </Reveal>
      </section>
    </>
  );
}

// An icon alias keeps the landing steps consistent with the operational iconography.
const ChefHatIcon = UtensilsCrossed;

function PublicMenu({
  go,
  products,
  name = "Casa do Pátio",
  mesaPath,
  deliveryPath,
  demo = true,
  theme = "",
  banner = "",
  logo = "",
  showHero = true,
  style,
  restaurantId,
}: MenuProps & {
  name?: string;
  mesaPath?: string;
  /** Caminho do delivery (/slug/delivery) - banner "Está em casa?" (26/12). */
  deliveryPath?: string;
  demo?: boolean;
  theme?: string;
  banner?: string;
  logo?: string;
  showHero?: boolean;
  style?: ThemeSettings;
  restaurantId?: string;
}) {
  const [category, setCategory] = useState("Todos");
  const [search, setSearch] = useState("");
  const [socialModalProduct, setSocialModalProduct] = useState<Product | null>(null);
  const social = useSocialMenuData(restaurantId);
  // Cor do restaurante; sem identidade salva, caí no verde da marca.
  const accentColor = theme || "#1e4433";
  const themeStyle = style ?? DEFAULT_THEME;
  const vars = themeVars(themeStyle, accentColor);
  const fontHref = fontLinkHref(themeStyle);
  // S4 (D12): chips de categoria derivam dos produtos que o cliente consegue
  // ver agora (disponível + janela de venda aberta), antes da seleção da
  // categoria e da busca - mesma regra do QR da mesa.
  const listed = products.filter((p) => p.available && isOpenNow(p.windows));
  const categories = ["Todos", ...new Set(listed.map((p) => p.category))];
  const visible = listed.filter(
    (p) =>
      (category === "Todos" || p.category === category) &&
      `${p.name} ${p.description}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="menu" style={vars}>
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      {showHero && (
        <div className="relative h-[300px] overflow-hidden sm:h-[370px]">
          {banner ? (
            <img
              src={banner}
              alt={`Interior de ${name}`}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0" style={{ background: accentColor }} />
          )}
          {/* Overlay do banner: com tema salvo, desligado = sem tinta; sem
              tema salvo (legado) mantém o degradê de leitura. */}
          {style ? (
            style.bannerOverlay.enabled ? (
              <div
                className="absolute inset-0"
                style={{
                  background: style.bannerOverlay.color,
                  opacity: style.bannerOverlay.opacity / 100,
                }}
              />
            ) : null
          ) : (
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(to right, ${accentColor}e6, ${accentColor}66, transparent)`,
              }}
            />
          )}
          {/* Decoração sutil do hero: anéis de traço fino dão profundidade
              sem competir com o texto. */}
          <div className="pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full border-[56px] border-white/[0.06] sm:h-72 sm:w-72" />
          <div className="pointer-events-none absolute -bottom-20 left-1/4 h-44 w-44 rounded-full border-[40px] border-white/[0.04]" />
          <div className="relative mx-auto flex h-full flex-col justify-center px-5 text-white md:px-8">
            <Reveal>
              {logo && (
                <img
                  src={logo}
                  alt=""
                  aria-hidden="true"
                  className="mb-4 h-14 w-14 rounded-xl bg-white object-contain p-1"
                />
              )}
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#c8f179]">
                {name.toUpperCase()} · CARDÁPIO PÚBLICO
              </p>
              <h1 className="mt-4 font-['Manrope'] text-[40px] font-extrabold tracking-[-0.06em] sm:text-[56px]">
                Feito para dar água na boca.
              </h1>
              <p className="mt-3 max-w-[460px] text-[14px] leading-6 text-white/75">
                Explore nossos sabores de onde estiver. Para fazer um pedido, escaneie o QR Code da
                sua mesa.
              </p>
            </Reveal>
          </div>
        </div>
      )}
      <div className="mx-auto px-5 py-12 md:px-8">
        <Reveal className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="eyebrow">ESCOLHA SEU FAVORITO</span>
            <h2 className="section-title mt-2">Nosso cardápio</h2>
          </div>
          <span className="flex items-center gap-2 rounded-full bg-[var(--soft-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--soft-fg)]">
            <Store size={14} /> {name}
          </span>
        </Reveal>
        <div className="relative mb-5 max-w-[430px]">
          <Search
            size={17}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar no cardápio..."
            aria-label="Buscar no cardápio"
            className="input-field w-full pl-11"
          />
        </div>
        {/* Chips de categoria: fundo transparente (o tema aparece) - sem o
            bg de card eles saem da regra CSS de sombra de cartão e deixam de
            parecer "bloco flutuante" sobre o fundo temático. O ativo leva a
            cor de destaque com a tinta de contraste (legível em accent claro). */}
        <Reveal delay={80} className="no-scrollbar mb-7 flex gap-2 overflow-x-auto pb-2">
          {categories.map((item) => (
            <button
              key={item}
              onClick={() => setCategory(item)}
              style={
                category === item
                  ? {
                      background: accentColor,
                      color: contrastInk(accentColor),
                      borderColor: accentColor,
                    }
                  : undefined
              }
              className={`rounded-full border px-4 py-2.5 text-[11px] font-bold transition-colors ${
                category === item
                  ? ""
                  : "border-[var(--card-border)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              }`}
            >
              {item}
            </button>
          ))}
        </Reveal>
        <div className="grid w-full min-w-0 grid-cols-1 gap-5 overflow-x-hidden md:grid-cols-2 lg:grid-cols-3">
          {visible.map((product, index) => {
            const stock = product.stockQty;
            const soldOut = stock === 0;
            const lastUnits = stock !== null && stock > 0 && stock <= 5;
            return (
              <Reveal key={product.id} delay={Math.min(index * 50, 250)}>
                <SocialProductCard
                  product={product}
                  extraMedia={social.mediaMap[product.id]}
                  metrics={social.metricsMap[product.id]}
                  liked={social.likedIds.has(product.id)}
                  accent={accentColor}
                  actionLabel="Ver prato"
                  soldOut={soldOut}
                  lowStock={lastUnits}
                  onOpen={() => setSocialModalProduct(product)}
                  onToggleLike={() => void social.toggleLike(product.id)}
                />
              </Reveal>
            );
          })}
        </div>
        {socialModalProduct && (
          <ReelsFeedModal
            products={visible}
            initialProductId={socialModalProduct.id}
            restaurantName={name}
            mediaMap={social.mediaMap}
            metricsMap={social.metricsMap}
            likedIds={social.likedIds}
            accent={accentColor}
            actionLabel="Pedir"
            onClose={() => setSocialModalProduct(null)}
            onToggleLike={(id) => void social.toggleLike(id)}
            onTrackView={social.trackView}
            renderSheet={(product, closeSheet) => (
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[12px] font-semibold text-[#55715a]">
                    {product.category}
                    {product.prepTimeMin ? ` · ~${product.prepTimeMin} min` : ""}
                  </p>
                  <Price
                    price={product.price}
                    compareAtPrice={product.compareAtPrice}
                    className="text-[18px] font-extrabold tabular-nums"
                    style={{ color: accentColor }}
                  />
                </div>
                {product.description && (
                  <p className="text-[13px] leading-6 text-[#3f5044]">{product.description}</p>
                )}
                {(deliveryPath || mesaPath) && (
                  <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
                    {deliveryPath && (
                      <button
                        type="button"
                        onClick={() => {
                          closeSheet();
                          setSocialModalProduct(null);
                          go(deliveryPath);
                        }}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3.5 text-[13px] font-extrabold text-white shadow-sm"
                        style={{ background: accentColor }}
                      >
                        <Truck size={15} /> Pedir no delivery
                      </button>
                    )}
                    {mesaPath && (
                      <button
                        type="button"
                        onClick={() => {
                          closeSheet();
                          setSocialModalProduct(null);
                          go(mesaPath);
                        }}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#dce4d9] py-3.5 text-[13px] font-bold text-[#1c2820] hover:bg-[#f2f5f0]"
                      >
                        Pedir na mesa
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          />
        )}
        {visible.length === 0 && (
          <div className="empty-state">Nenhum item encontrado. Experimente outra busca.</div>
        )}
        <Reveal className="mt-12">
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl p-7 text-white shadow-[0_22px_50px_rgba(0,0,0,0.18)]"
            style={{ background: accentColor }}
          >
            <div>
              <h3 className="text-[20px] font-bold">Já está no restaurante?</h3>
              <p className="mt-1 text-[12px] text-white/65">
                {demo
                  ? "Escaneie o QR Code da mesa para fazer seu pedido. Ou experimente a demonstração."
                  : "Escaneie o QR Code da sua mesa para enviar o pedido direto para a cozinha."}
              </p>
            </div>
            {mesaPath ? (
              <button
                onClick={() => go(mesaPath)}
                className="flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-[12px] font-bold text-[var(--accent)]"
              >
                Fazer pedido na mesa <ArrowRight size={16} />
              </button>
            ) : (
              demo && (
                <button
                  onClick={() => go("/mesa")}
                  className="flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-[12px] font-bold text-[var(--accent)]"
                >
                  Escolher mesa <ArrowRight size={16} />
                </button>
              )
            )}
          </div>
        </Reveal>
        {/* 26/12: o contraponto de quem acessa DE CASA - o banner do restaurante
            só fala de mesa; o delivery merece a mesma clareza (fluxo direto:
            cardápio → carrinho → checkout, sem mesa nenhuma). */}
        {deliveryPath && (
          <Reveal className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-7">
              <div>
                <h3 className="text-[20px] font-bold text-[var(--text)]">Está em casa?</h3>
                <p className="mt-1 max-w-[460px] text-[12px] leading-5 text-[var(--muted)]">
                  Peça delivery ou retire no balcão - cardápio completo e pagamento online, direto
                  do navegador. Sem mesa, sem aplicativo.
                </p>
              </div>
              <button
                onClick={() => go(deliveryPath)}
                className="flex items-center gap-2 rounded-xl px-5 py-3 text-[12px] font-bold text-white transition-transform hover:-translate-y-0.5"
                style={{ background: accentColor }}
              >
                <Truck size={15} /> Peça delivery <ArrowRight size={16} />
              </button>
            </div>
          </Reveal>
        )}
      </div>
    </div>
  );
}

// Restaurante existe mas o cardápio está em rascunho: o QR impresso continua
// abrindo esta tela em vez de um 404 - quem já imprimiu não se perde.
export function UnderConstruction({ restaurant, go }: { restaurant: Restaurant; go: Props["go"] }) {
  const accentColor = restaurant.theme_color || "#1e4433";
  const style = restaurant.theme;
  const vars = style ? themeVars(style, accentColor) : undefined;
  const fontHref = style ? fontLinkHref(style) : null;
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-[560px] flex-col items-center justify-center px-5 py-16">
      <div
        className={
          vars
            ? "menu"
            : "w-full overflow-hidden rounded-3xl border border-[#e6ebe4] bg-white text-center shadow-[0_18px_50px_rgba(24,52,45,0.08)]"
        }
        style={vars}
      >
        {fontHref && <link rel="stylesheet" href={fontHref} />}
        <div className="relative h-[190px] overflow-hidden" style={{ background: accentColor }}>
          <img
            src={restaurant.banner_url || photo}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
          {restaurant.logo_url && (
            <img
              src={restaurant.logo_url}
              alt=""
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white object-contain p-2"
            />
          )}
        </div>
        <div className="p-7 sm:p-9">
          <span className="eyebrow">CARDÁPIO EM CONSTRUÇÃO</span>
          <h1 className="mt-3 text-[26px] font-extrabold leading-tight text-[var(--text)]">
            {restaurant.name} está quase no ar.
          </h1>
          <p className="mt-3 text-[13px] leading-6 text-[var(--muted)]">
            Estamos preparando este cardápio. Volte em breve - se você está na mesa, pergunte à
            equipe se o cardápio já foi publicado.
          </p>
          <button onClick={() => go("/")} className="btn-primary mt-6">
            Voltar ao início <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

// Header da empresa: só a identidade do restaurante. Sem "Entrar"/"Começar
// grátis" e sem os links do site - quem chegou aqui veio pelo QR ou pelo link
// público, então a página é do restaurante, não da plataforma.
export function RestaurantHeader({
  restaurant,
  accent,
  style,
  onMenu,
  onHome,
}: {
  restaurant: Restaurant;
  accent: string;
  style?: ThemeSettings;
  /** "Ver cardápio": ausente = botão escondido (página de pedido e delivery
   *  não precisam dele - spec 2026-12-24). */
  onMenu?: () => void;
  /** Logo/nome voltam para a página principal do restaurante. */
  onHome?: () => void;
}) {
  // O header é SEMPRE temático: sem tema salvo cai no DEFAULT_THEME (o visual
  // de sempre). A cor do header vem de --header-bg (auto = contraste com o
  // fundo da página, ou a cor fixa escolhida no estúdio) - fica com cara
  // própria, diferente do fundo, e mantém sticky/borda/blur em vez de perder
  // tudo quando havia tema (bug antigo: a classe `menu` substituía o header).
  const themeStyle = style ?? DEFAULT_THEME;
  const vars = themeVars(themeStyle, accent);
  const fontHref = fontLinkHref(themeStyle);
  // Identidade: logo do dono ou, na ausência, a inicial do nome num chip do
  // acento - o header nunca fica com um buraco no lugar do logo.
  const initial = restaurant.name.trim().charAt(0).toUpperCase() || "R";
  const brand = (
    <>
      {restaurant.logo_url ? (
        <img
          src={restaurant.logo_url}
          alt=""
          aria-hidden="true"
          className="h-11 w-11 shrink-0 rounded-xl border border-[var(--header-border)] bg-white object-contain p-1 shadow-sm"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[16px] font-extrabold shadow-sm"
          style={{ background: "var(--accent)", color: "var(--btn-fg)" }}
        >
          {initial}
        </span>
      )}
      <span className="min-w-0">
        <span
          className="block truncate text-[16px] font-extrabold leading-tight tracking-[-0.04em] sm:text-[17px]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {restaurant.name}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em]">
          <span className="shrink-0" style={{ color: "var(--header-accent)" }}>
            Cardápio digital
          </span>
          {restaurant.city && (
            <>
              <span aria-hidden="true" className="shrink-0 opacity-40">
                ·
              </span>
              <span
                className="flex min-w-0 items-center gap-1 truncate normal-case tracking-normal"
                style={{ color: "var(--header-fg)", opacity: 0.62 }}
              >
                <MapPin size={11} className="shrink-0" />
                <span className="truncate">{restaurant.city}</span>
              </span>
            </>
          )}
        </span>
      </span>
    </>
  );
  return (
    <header
      className="sticky top-0 z-40 border-b backdrop-blur-md"
      style={{
        ...vars,
        background: "var(--header-bg)",
        borderColor: "var(--header-border)",
        boxShadow: "0 1px 2px rgba(15, 23, 20, 0.05)",
      }}
    >
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      {/* Filete de acento na base - amarra a identidade do cardápio no topo
          (mesma assinatura do header da TV de pedidos). */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[2px]"
        style={{ background: "var(--accent)" }}
      />
      <div
        className="mx-auto flex h-[76px] items-center gap-3 px-5 md:px-8"
        style={{ color: "var(--header-fg)", fontFamily: "var(--font-menu)" }}
      >
        {onHome ? (
          <button
            type="button"
            onClick={onHome}
            aria-label="Voltar para a página principal"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left transition-opacity hover:opacity-85"
          >
            {brand}
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-3">{brand}</span>
        )}
        {onMenu && (
          <button
            onClick={onMenu}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 px-4 text-[12px] font-bold transition-transform hover:-translate-y-px"
            style={{
              background: "var(--btn-bg)",
              color: "var(--btn-fg)",
              borderRadius: "var(--btn-radius)",
            }}
          >
            Ver cardápio <ArrowRight size={15} />
          </button>
        )}
      </div>
    </header>
  );
}

// Página pública do restaurante: hero, sobre, horário/endereço e cardápio.
// Substitui o layout SaaS (header com Entrar/Começar + footer) nessa rota.
function RestaurantPage({ slug, go }: { slug: string; go: Props["go"] }) {
  const menu = usePublicMenu(slug);
  const restaurant = menu.restaurant;
  // Título/descrição por restaurante no <head> (SEO 2026-10-23); rota de
  // mesa vira noindex. Só aplica quando o nome já carregou.
  usePageMeta(`/${slug}`, restaurant?.name ?? null);
  const accent = restaurant?.theme_color || "#1e4433";
  const style = restaurant?.theme;
  const [deliveryEnabled, setDeliveryEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (!restaurant?.id) {
      setDeliveryEnabled(null);
      return;
    }
    let cancelled = false;
    void import("./lib/realdata").then(async ({ fetchDeliverySettings }) => {
      const settings = await fetchDeliverySettings(restaurant.id);
      if (cancelled) return;
      setDeliveryEnabled(settings ? settings.enabled !== false : true);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurant?.id]);
  const scrollToMenu = () =>
    document.getElementById("cardapio")?.scrollIntoView({ behavior: "smooth", block: "start" });

  if (menu.loading)
    return (
      <div className="mx-auto px-5 py-24 text-center text-[13px] text-[#8a968b]">
        Carregando cardápio...
      </div>
    );
  if (!restaurant)
    // D11 do spec S1: mensagem ÚNICA para slug inexistente e para cardápio
    // suspenso - distinguir os dois vaza que o restaurante existe.
    return (
      <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
        <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#c8dabb]">404</span>
        <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">
          Cardápio temporariamente indisponível
        </h1>
        <p className="mt-3 text-[13px] leading-6 text-[#849287]">
          Este cardápio não está acessível no momento. Tente novamente em instantes.
        </p>
        <button onClick={() => window.location.reload()} className="btn-primary mt-7">
          Tentar novamente <ArrowRight size={16} />
        </button>
      </div>
    );

  const activeTables = menu.tables.filter((table) => table.active);
  const firstTable = activeTables[0];
  const mesaPath =
    activeTables.length === 1 && firstTable
      ? tableQrPath(slug, firstTable.id)
      : tableListPath(slug);
  // A página inteira vive dentro de um wrapper `.menu`: o fundo (e a estampa)
  // escolhido no estúdio pintam TODAS as seções - antes só o cardápio pegava a
  // cor e "Sobre"/"Contato" ficavam brancos no escuro.
  const pageStyle = style ?? DEFAULT_THEME;
  const pageVars = themeVars(pageStyle, accent);
  const about = restaurant.description.trim();
  const fullAddress = fullDisplayAddress(restaurant.address, restaurant.city, restaurant.cep);
  const socials = socialLinksForDisplay(restaurant.social_links);
  const facts = [
    {
      label: "Itens no cardápio",
      value: String(menu.products.filter((product) => product.available).length),
    },
    { label: "Categorias", value: String(menu.categories.length) },
    { label: "Mesas com QR Code", value: String(activeTables.length) },
    ...(restaurant.city ? [{ label: "Cidade", value: restaurant.city }] : []),
  ];
  const contact = [
    {
      icon: Clock3,
      label: "Horário de funcionamento",
      value: restaurant.hours.trim() || "Consulte a equipe do restaurante",
    },
    ...(fullAddress
      ? [
          {
            icon: MapPin,
            label: "Endereço",
            value: fullAddress,
          },
        ]
      : []),
    ...(restaurant.phone.trim()
      ? [{ icon: Phone, label: "Telefone / WhatsApp", value: restaurant.phone.trim() }]
      : []),
  ];

  return (
    <div className="menu" style={pageVars}>
      <RestaurantHeader
        restaurant={restaurant}
        accent={accent}
        style={style}
        onMenu={scrollToMenu}
        onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      />
      <main>
        {!restaurant.published ? (
          <UnderConstruction restaurant={restaurant} go={go} />
        ) : (
          <>
            <section className="relative overflow-hidden bg-[#0e1512]">
              {restaurant.banner_url ? (
                <img
                  src={restaurant.banner_url}
                  alt=""
                  aria-hidden="true"
                  className="hero-ken-burns absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <div className="absolute inset-0" style={{ background: accent }} />
              )}
              {/* Overlay cinematográfico + brilho ambiente na cor da marca */}
              {style ? (
                style.bannerOverlay.enabled ? (
                  <div
                    className="absolute inset-0"
                    style={{
                      background: style.bannerOverlay.color,
                      opacity: Math.max(style.bannerOverlay.opacity, 45) / 100,
                    }}
                  />
                ) : (
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(120deg, rgba(10,14,12,0.78) 0%, rgba(10,14,12,0.45) 55%, rgba(10,14,12,0.28) 100%)",
                    }}
                  />
                )
              ) : (
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(120deg, ${accent}f2 0%, rgba(12,18,15,0.68) 60%, rgba(12,18,15,0.38) 100%)`,
                  }}
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full opacity-35 blur-3xl"
                style={{ background: accent }}
              />
              <div className="relative mx-auto flex min-h-[420px] max-w-6xl flex-col justify-center px-5 py-14 sm:min-h-[460px] md:px-8">
                <div className="flex flex-wrap items-center gap-3">
                  {restaurant.logo_url && (
                    <img
                      src={restaurant.logo_url}
                      alt=""
                      aria-hidden="true"
                      className="h-16 w-16 rounded-2xl border-2 border-white/90 bg-white object-contain p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.35)] sm:h-20 sm:w-20"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white backdrop-blur-md">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                      Cardápio digital
                    </span>
                    {restaurant.city && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3.5 py-1.5 text-[11px] font-semibold text-white/95 backdrop-blur-md">
                        <MapPin size={13} /> {restaurant.city}
                      </span>
                    )}
                  </div>
                </div>
                <h1 className="mt-6 max-w-[780px] font-['Manrope'] text-[38px] font-extrabold leading-[1.03] tracking-[-0.055em] text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.35)] sm:text-[54px] lg:text-[62px]">
                  {restaurant.name}
                </h1>
                {/* Jornada dupla explícita (26/12): quem está NA MESA escaneia o
                    QR; quem está EM CASA pede delivery - o /slug não pode
                    empurrar o cliente de casa para o fluxo de mesa. */}
                <p className="mt-4 max-w-[540px] text-[14px] leading-7 text-white/90 sm:text-[15px]">
                  Na mesa? Aponte a câmera pro QR e o pedido sai direto pra cozinha. Em casa? Peça
                  delivery e receba onde estiver. Tudo pelo celular, sem baixar aplicativo.
                </p>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <button
                    type="button"
                    onClick={scrollToMenu}
                    className="hero-cta-primary group inline-flex w-full items-center justify-center gap-2.5 rounded-2xl bg-white px-7 py-4 text-[13px] font-extrabold shadow-[0_14px_34px_rgba(0,0,0,0.28)] transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_40px_rgba(0,0,0,0.36)] sm:w-auto"
                    style={{ color: accent }}
                  >
                    <UtensilsCrossed size={16} />
                    Ver cardápio
                    <ArrowRight
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => go(deliveryPath(slug))}
                    className={`group inline-flex w-full items-center justify-center gap-2.5 rounded-2xl border px-7 py-4 text-[13px] font-extrabold backdrop-blur-md transition-all hover:-translate-y-0.5 sm:w-auto ${
                      deliveryEnabled === false
                        ? "border-white/20 bg-black/30 text-white/80 hover:bg-black/45"
                        : "border-white/35 bg-white/15 text-white shadow-[0_10px_28px_rgba(0,0,0,0.18)] hover:bg-white/25"
                    }`}
                  >
                    <Truck size={16} />
                    {deliveryEnabled === false ? "Delivery fechado" : "Pedir Delivery"}
                    <ArrowUpRight
                      size={16}
                      className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </button>
                  {activeTables.length > 0 && (
                    <button
                      type="button"
                      onClick={() => go(mesaPath)}
                      className="group inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/25 bg-black/25 px-6 py-4 text-[13px] font-bold text-white/95 backdrop-blur-md transition-all hover:-translate-y-0.5 hover:bg-black/40 sm:w-auto"
                    >
                      <QrCode size={15} />
                      Escolher mesa
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="mx-auto grid gap-10 px-5 py-14 md:grid-cols-[1.15fr_0.85fr] md:px-8">
              <div>
                <span className="eyebrow" style={{ color: accent }}>
                  SOBRE NÓS
                </span>
                <h2 className="mt-3 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.055em] text-[var(--text)] md:text-[38px]">
                  Um lugar feito para <span style={{ color: accent }}>boas mesas</span>.
                </h2>
                <p className="mt-5 max-w-[640px] whitespace-pre-line text-[14px] leading-8 text-[var(--muted)]">
                  {about ||
                    `${restaurant.name}${
                      restaurant.city ? `, em ${restaurant.city}` : ""
                    }, recebe você com um cardápio digital direto na mesa: escolha os pratos, personalise como quiser e acompanhe o pedido do começo ao fim no celular.`}
                </p>
              </div>
              <div className="h-fit rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6">
                <dl className="divide-y divide-[var(--card-border)]">
                  {facts.map((fact) => (
                    <div
                      key={fact.label}
                      className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0"
                    >
                      <dt className="text-[12px] font-semibold text-[var(--muted)]">
                        {fact.label}
                      </dt>
                      <dd className="text-[15px] font-extrabold text-[var(--text)]">
                        {fact.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>

            <section className="border-y border-[var(--card-border)]">
              <div className="mx-auto grid gap-7 px-5 py-12 sm:grid-cols-2 lg:grid-cols-3 md:px-8">
                {contact.map((item) => (
                  <div key={item.label} className="flex items-start gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--btn-fg)]"
                      style={{ background: "var(--btn-bg)" }}
                    >
                      <item.icon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
                        {item.label}
                      </p>
                      <p className="mt-1.5 text-[14px] font-semibold leading-6 text-[var(--text)]">
                        {item.value}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {socials.length > 0 && (
                <div className="mx-auto border-t border-[var(--card-border)] px-5 pb-10 md:px-8">
                  <div className="flex flex-wrap items-center gap-3 pt-7">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
                      Redes sociais
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {socials.map((social) => {
                        const Icon = SOCIAL_ICONS[social.key];
                        return (
                          <a
                            key={social.key}
                            href={social.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 rounded-full border border-[var(--card-border)] bg-[var(--card-bg)] px-3.5 py-2 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <Icon size={14} /> {social.label}
                          </a>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <div id="cardapio" className="scroll-mt-[76px]">
              <PublicMenu
                go={go}
                restaurantId={restaurant.id}
                products={menu.products}
                name={restaurant.name}
                mesaPath={mesaPath}
                deliveryPath={deliveryPath(slug)}
                demo={false}
                theme={restaurant.theme_color}
                banner={restaurant.banner_url}
                logo={restaurant.logo_url}
                showHero={false}
                style={restaurant.theme}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}

type AuthMode = "login" | "signup" | "forgot" | "reset";

const AUTH_COPY: Record<
  AuthMode,
  { eyebrow: string; title: string; description: string; action: string }
> = {
  login: {
    eyebrow: "BEM-VINDO DE VOLTA",
    title: "Que bom ter você de volta.",
    description: "Acesse a área do seu restaurante com seu e-mail e senha.",
    action: "Entrar no painel",
  },
  signup: {
    eyebrow: "COMECE GRATUITAMENTE",
    title: "Vamos começar uma nova história?",
    description: "Crie sua conta e monte o cardápio do seu restaurante em minutos.",
    action: "Criar conta e testar grátis",
  },
  forgot: {
    eyebrow: "RECUPERAR ACESSO",
    title: "Vamos recuperar seu acesso.",
    description:
      "Informe o e-mail da sua conta e enviaremos um link para você criar uma nova senha.",
    action: "Enviar link de recuperação",
  },
  reset: {
    eyebrow: "NOVA SENHA",
    title: "Escolha uma nova senha.",
    description: "Defina uma senha forte para proteger o acesso à sua conta.",
    action: "Salvar nova senha",
  },
};

function Auth({ go, mode, authApi }: { go: Props["go"]; mode: AuthMode; authApi: AuthApi }) {
  const signup = mode === "signup";
  const forgot = mode === "forgot";
  const reset = mode === "reset";
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const { session, ready: sessionReady } = useSession();
  const [hasToken] = useState(() => reset && readRecoveryHash());
  const copy = AUTH_COPY[mode];
  const resetPending = reset && !sessionReady;
  const resetInvalid = reset && sessionReady && (!hasToken || !session);
  const resetReady = reset && sessionReady && hasToken && Boolean(session);
  const hideForm = (reset && (resetPending || resetInvalid || delivered)) || (forgot && delivered);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!authApi.configured) {
      setError("Serviço de autenticação não configurado. Fale com o suporte.");
      return;
    }

    if (forgot) {
      setBusy(true);
      try {
        const failure = await requestPasswordReset(email);
        if (failure) {
          setError(failure);
          return;
        }
        setDelivered(true);
        setSuccess(
          "Se este e-mail tiver uma conta, enviamos um link de recuperação. Confira a caixa de entrada e o spam.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    if (reset) {
      const ruleError = passwordError(password);
      if (ruleError) {
        setError(ruleError);
        return;
      }
      if (password !== confirm) {
        setError("A confirmação não corresponde à nova senha.");
        return;
      }
      setBusy(true);
      try {
        const failure = await setUserPassword(password);
        if (failure) {
          setError(failure);
          return;
        }
        clearUrlHash();
        await signOut();
        setDelivered(true);
        setSuccess("Senha alterada com sucesso.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (signup && !consent) {
      setError("Aceite os termos para continuar.");
      return;
    }
    if (signup) {
      const ruleError = passwordError(password);
      if (ruleError) {
        setError(ruleError);
        return;
      }
    }
    setBusy(true);
    try {
      if (signup) {
        const plan =
          new URLSearchParams(window.location.search).get("plano") === "profissional"
            ? "profissional"
            : "basico";
        const result = await authApi.signUp({
          email,
          password,
          restaurantName: name.trim() || "Meu Restaurante",
          plan,
          name: name.trim(),
          termsAccepted: consent,
        });
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.needsConfirmation) {
          setSuccess(
            "Conta criada! Confirme o e-mail que enviamos (confira o spam) e entre em seguida.",
          );
          return;
        }
        setSuccess("Conta criada! Abrindo seu painel...");
        go("/app/customer");
      } else {
        const result = await authApi.signIn({ email, password });
        if (result.error) {
          setError(result.error);
          return;
        }
        go(result.superAdmin ? "/super-admin" : "/app/customer");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-[calc(100vh-76px)] bg-[#f7f8f4]">
      <div className="mx-auto grid items-stretch px-5  md:px-16 py-10 lg:grid-cols-2 lg:gap-14 lg:pb-16">
        <div className="flex flex-col justify-center">
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 className="mt-3 font-['Manrope'] text-[36px] font-extrabold leading-tight tracking-[-0.055em] text-[#1e3d2c] sm:text-[43px]">
            {copy.title}
          </h1>
          <p className="mt-3 max-w-[440px] text-[13px] leading-6 text-[#849388]">
            {copy.description}
          </p>
          {reset && resetPending && (
            <p className="mt-9 max-w-[460px] rounded-xl border border-[#e3eadf] bg-white px-4 py-5 text-[13px] text-[#7f8f82]">
              Validando o link de recuperação...
            </p>
          )}
          {reset && resetInvalid && (
            <div className="mt-9 max-w-[460px] rounded-xl border border-[#f0e2d8] bg-white px-5 py-6">
              <p className="text-[13px] font-semibold text-[#1e3d2c]">
                Este link expirou ou já foi usado.
              </p>
              <p className="mt-2 text-[12px] leading-5 text-[#849388]">
                Peça um novo link de recuperação para continuar.
              </p>
              <button
                type="button"
                onClick={() => go("/esqueci-senha")}
                className="btn-primary mt-4"
              >
                Pedir novo link <ArrowRight size={17} />
              </button>
            </div>
          )}
          {reset && delivered && (
            <div className="mt-9 max-w-[460px] rounded-xl border border-[#cfe6c9] bg-[#edf7e9] px-5 py-6">
              <p className="text-[13px] font-semibold text-[#3e774a]">{success}</p>
              <button type="button" onClick={() => go("/login")} className="btn-primary mt-4">
                Ir para o login <ArrowRight size={17} />
              </button>
            </div>
          )}
          {forgot && delivered && (
            <div className="mt-9 max-w-[460px] rounded-xl border border-[#cfe6c9] bg-[#edf7e9] px-5 py-6">
              <p className="text-[13px] leading-6 text-[#3e774a]">{success}</p>
              <button type="button" onClick={() => go("/login")} className="btn-primary mt-4">
                Voltar para o login <ArrowRight size={17} />
              </button>
            </div>
          )}
          {!hideForm && (
            <form onSubmit={submit} className="mt-9 max-w-[460px] space-y-4">
              {signup && (
                <>
                  <label className="block text-[12px] font-bold text-[#354e3b]">
                    Nome do restaurante
                    <input
                      required
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Ex: Casa do Pátio"
                      className="input-field mt-2 w-full"
                    />
                  </label>
                  <label className="mt-4 flex items-start gap-2">
                    <input
                      type="checkbox"
                      required
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-1 h-4 w-4 accent-green-600"
                    />
                    <span className="text-[12px] text-[#647469]">
                      Aceito os{" "}
                      <button
                        type="button"
                        onClick={() => go("/termos")}
                        className="underline hover:text-[#1e4433]"
                      >
                        Termos de Uso
                      </button>{" "}
                      e a{" "}
                      <button
                        type="button"
                        onClick={() => go("/privacidade")}
                        className="underline hover:text-[#1e4433]"
                      >
                        Política de Privacidade
                      </button>
                      .
                    </span>
                  </label>
                </>
              )}
              {mode !== "reset" && (
                <label className="block text-[12px] font-bold text-[#354e3b]">
                  E-mail
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="voce@restaurante.com"
                    className="input-field mt-2 w-full"
                  />
                </label>
              )}
              {mode === "login" && (
                <label className="block text-[12px] font-bold text-[#354e3b]">
                  Senha
                  <div className="relative mt-2">
                    <input
                      required
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Sua senha"
                      className="input-field w-full pr-12"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8f9b8f]"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>
              )}
              {signup && <PasswordFields label="Senha" value={password} onChange={setPassword} />}
              {resetReady && (
                <>
                  <PasswordFields
                    label="Nova senha"
                    value={password}
                    onChange={setPassword}
                    placeholder="Sua nova senha"
                  />
                  <PasswordFields
                    label="Confirmar nova senha"
                    value={confirm}
                    onChange={setConfirm}
                    placeholder="Repita a nova senha"
                  />
                </>
              )}
              {signup && (
                <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-5 text-[#55715a]">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    className="mt-1 accent-[#2c5c3f]"
                  />
                  <span>
                    Li e concordo com os{" "}
                    <button
                      type="button"
                      className="font-bold text-[#2b6340] underline"
                      onClick={() => go("/termos")}
                    >
                      Termos de Uso
                    </button>{" "}
                    e a{" "}
                    <button
                      type="button"
                      className="font-bold text-[#2b6340] underline"
                      onClick={() => go("/privacidade")}
                    >
                      Política de Privacidade
                    </button>
                    .
                  </span>
                </label>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]"
                >
                  {error}
                </p>
              )}
              {success && (
                <p
                  role="status"
                  className="rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
                >
                  {success}
                </p>
              )}
              <button type="submit" disabled={busy} className="btn-primary w-full justify-center">
                {busy ? "Aguarde..." : copy.action} <ArrowRight size={17} />
              </button>
              <p className="text-center text-[11px] leading-5 text-[#55715a]">
                Autenticação segura. Seus dados pertencem a você.
              </p>
            </form>
          )}
          <div className="mt-6 flex max-w-[460px] items-center justify-between gap-4 text-[12px]">
            {mode === "login" && (
              <button
                onClick={() => go("/esqueci-senha")}
                className="text-[#55715a] hover:text-[#27563b]"
              >
                Esqueci minha senha
              </button>
            )}
            {mode === "forgot" ? (
              <button
                onClick={() => go("/login")}
                className="font-semibold text-[#386848] hover:underline"
              >
                ← Voltar para entrar
              </button>
            ) : mode === "reset" ? (
              <button
                onClick={() => go("/esqueci-senha")}
                className="font-semibold text-[#386848] hover:underline"
              >
                Pedir outro link
              </button>
            ) : (
              <button
                onClick={() => go(signup ? "/login" : "/cadastro")}
                className="font-semibold text-[#386848] hover:underline"
              >
                {signup ? "Já tem conta? Entrar" : "Ainda não tem conta? Cadastre-se"}
              </button>
            )}
          </div>
        </div>
        <div className="relative mt-12 hidden min-h-[600px] overflow-hidden rounded-[28px] bg-[#1d432f] lg:block">
          <img
            src={photo}
            alt="Interior de um restaurante"
            className="absolute inset-0 h-full w-full object-cover opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#122c20]/95 via-[#122c20]/15 to-transparent" />
          <div className="absolute bottom-10 left-10 right-10 text-white">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#c8f179] text-[#204633]">
              <QrCode size={25} />
            </span>
            <p className="mt-5 font-['Manrope'] text-[28px] font-extrabold leading-tight tracking-[-0.04em]">
              O melhor da tecnologia é fazer as pessoas se encontrarem.
            </p>
            <p className="mt-3 text-[12px] text-white/65">
              Menos espera. Mais encontros ao redor da mesa.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Páginas legais extraídas para src/LegalPages.tsx (code organization / bundle menor).

// ============================================================
// Fase 3: DeliveryPage - Página pública de delivery (redesign premium)
// ============================================================
function DeliveryPage({ slug, go }: { slug: string; go: Props["go"] }) {
  const menu = usePublicMenu(slug);
  const restaurant = menu.restaurant;
  usePageMeta(deliveryPath(slug), restaurant?.name ?? null);
  const accent = restaurant?.theme_color || "#1e4433";
  const style = restaurant?.theme;

  // Fase 3 (item 6): carrinho persistente em localStorage por loja.
  const [cart, setCart] = useState<DeliveryCartItem[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [deliverySettings, setDeliverySettings] = useState<any>(null);
  const [deliveryZones, setDeliveryZones] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("Todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerStep, setDrawerStep] = useState<"cart" | "checkout">("cart");
  const [addedToast, setAddedToast] = useState<string | null>(null);
  const social = useSocialMenuData(restaurant?.id);

  useEffect(() => {
    if (!restaurant) return;
    setCart(loadDeliveryCart(restaurant.id));
    setCartLoaded(true);
  }, [restaurant?.id]);

  useEffect(() => {
    if (!restaurant || !cartLoaded) return;
    saveDeliveryCart(restaurant.id, cart);
  }, [restaurant?.id, cart, cartLoaded]);

  useEffect(() => {
    if (!restaurant) return;
    let cancelled = false;
    void import("./lib/realdata").then(async ({ fetchDeliverySettings, fetchDeliveryZones }) => {
      const [settings, zones] = await Promise.all([
        fetchDeliverySettings(restaurant.id),
        fetchDeliveryZones(restaurant.id),
      ]);
      if (cancelled) return;
      setDeliverySettings(settings);
      setDeliveryZones(zones);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurant?.id]);

  // Esc fecha modal de produto ou gaveta do carrinho.
  useEffect(() => {
    if (!selectedProduct && !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selectedProduct) setSelectedProduct(null);
      else if (drawerOpen) setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedProduct, drawerOpen]);

  const addToCart = (item: Omit<DeliveryCartItem, "id">) => {
    setCart((current) => addDeliveryItem(current, item));
    setAddedToast(`${item.quantity}× ${item.name} adicionado à sacola`);
    window.setTimeout(() => setAddedToast((prev) => (prev?.includes(item.name) ? null : prev)), 2600);
  };
  const changeQty = (id: string, delta: number) =>
    setCart((current) => changeDeliveryQuantity(current, id, delta));
  const removeLine = (id: string) => setCart((current) => removeDeliveryItem(current, id));
  const resetCart = () => {
    if (restaurant) clearDeliveryCart(restaurant.id);
    setCart([]);
    setDrawerStep("cart");
  };

  if (menu.loading)
    return (
      <div className="mx-auto flex min-h-[60vh] flex-col items-center justify-center gap-3 px-5 text-center">
        <div
          className="h-8 w-8 animate-spin rounded-full border-2 border-[#e3e9df]"
          style={{ borderTopColor: accent }}
        />
        <p className="text-[13px] font-medium text-[#55715a]">Carregando cardápio...</p>
      </div>
    );
  if (!restaurant)
    return (
      <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
        <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#55715a]">404</span>
        <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">Delivery indisponível</h1>
        <p className="mt-3 text-[13px] leading-6 text-[#55715a]">
          Este delivery não está acessível no momento.
        </p>
        <button onClick={() => window.location.reload()} className="btn-primary mt-7">
          Tentar novamente <ArrowRight size={16} />
        </button>
      </div>
    );
  if (!restaurant.published)
    return (
      <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
        <UnderConstruction restaurant={restaurant} go={go} />
      </div>
    );

  const availableProducts = menu.products.filter(
    (product) => product.available && isOpenNow(product.windows),
  );
  const categories = [...new Set(availableProducts.map((p) => p.category))].filter(Boolean);
  const needle = searchQuery.trim().toLowerCase();
  const filteredProducts = availableProducts.filter((p) => {
    if (selectedCategory !== "Todos" && p.category !== selectedCategory) return false;
    if (
      needle &&
      !p.name.toLowerCase().includes(needle) &&
      !(p.description ?? "").toLowerCase().includes(needle)
    )
      return false;
    return true;
  });
  const visibleCategories = [...new Set(filteredProducts.map((p) => p.category))].filter(Boolean);
  const cartCount = deliveryCartCount(cart);
  const cartTotal = deliveryCartTotal(cart);
  const prepTimeMin = Number(deliverySettings?.prep_time_min ?? 0);
  const minOrderCents = Number(deliverySettings?.min_order_cents ?? 0);
  const deliveryClosed = deliverySettings && deliverySettings.enabled === false;
  const qtyInCart = (productId: string) =>
    cart.filter((i) => i.productId === productId).reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="min-h-screen bg-[#f6f6f4] pb-28">
      <RestaurantHeader
        restaurant={restaurant}
        accent={accent}
        style={style}
        onHome={() => go(`/${slug}`)}
      />

      <main id="conteudo" tabIndex={-1}>
        {/* Hero compacto e apetitoso */}
        <section className="relative overflow-hidden bg-[#1a1a1a]">
          {restaurant.banner_url ? (
            <img
              src={restaurant.banner_url}
              alt=""
              aria-hidden="true"
              className="hero-ken-burns absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0" style={{ background: accent }} />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(15,15,15,0.45) 0%, rgba(15,15,15,0.78) 100%)",
            }}
          />
          <div className="relative mx-auto max-w-6xl px-5 py-10 sm:py-14 md:px-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex items-start gap-4 sm:gap-5">
                {restaurant.logo_url ? (
                  <img
                    src={restaurant.logo_url}
                    alt={restaurant.name}
                    className="h-20 w-20 shrink-0 rounded-2xl border-2 border-white/90 bg-white object-contain p-1.5 shadow-lg sm:h-24 sm:w-24"
                  />
                ) : (
                  <div
                    className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-white/80 text-white shadow-lg sm:h-24 sm:w-24"
                    style={{ background: accent }}
                  >
                    <Store size={32} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#1f2937] shadow-sm">
                      <Truck size={11} style={{ color: accent }} /> Delivery
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                        deliveryClosed
                          ? "bg-red-500/90 text-white"
                          : "bg-emerald-500/90 text-white"
                      }`}
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                      {deliveryClosed ? "Indisponível" : "Aberto para pedidos"}
                    </span>
                  </div>
                  <h1 className="font-['Manrope'] text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-white sm:text-[40px]">
                    {restaurant.name}
                  </h1>
                  {restaurant.description && (
                    <p className="mt-1.5 max-w-xl text-[13px] leading-5 text-white/85 line-clamp-2">
                      {restaurant.description}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] font-medium text-white/90">
                    {restaurant.city && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={13} /> {restaurant.city}
                      </span>
                    )}
                    {prepTimeMin > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Clock3 size={13} /> {prepTimeMin}–{prepTimeMin + 15} min
                      </span>
                    )}
                    {minOrderCents > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Wallet size={13} /> Pedido mín. {money(minOrderCents / 100)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Barra sticky de busca + categorias + sacola */}
        <div className="sticky top-0 z-30 border-b border-[#e5e7e3] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-3 md:flex-row md:items-center md:justify-between md:px-8">
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5 md:pb-0">
              {["Todos", ...categories].map((category) => {
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`shrink-0 rounded-full px-4 py-2 text-[12px] font-bold transition-all ${
                      active
                        ? "text-white shadow-sm"
                        : "border border-[#e3e7e0] bg-white text-[#4b5c50] hover:bg-[#f3f6f1]"
                    }`}
                    style={active ? { background: accent } : undefined}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2.5 md:shrink-0">
              <label className="relative flex-1 md:w-64">
                <span className="sr-only">Buscar no cardápio</span>
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7a6f]"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar prato ou bebida..."
                  className="w-full rounded-full border border-[#e3e7e0] bg-[#f7f8f6] py-2 pl-9 pr-3 text-[12px] text-[#1f2e24] placeholder:text-[#6b7a6f] focus:border-[#9eb1a0] focus:bg-white focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setDrawerStep("cart");
                  setDrawerOpen(true);
                }}
                className="relative inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[12px] font-extrabold text-white shadow-sm transition-transform hover:-translate-y-0.5"
                style={{ background: accent }}
              >
                <ShoppingBag size={15} />
                <span className="hidden sm:inline">Sacola</span>
                {cartCount > 0 && (
                  <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-[#1f2e24]">
                    {cartCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Lista de produtos */}
        <section id="cardapio" className="mx-auto max-w-6xl px-5 py-8 md:px-8">
          {deliveryClosed && (
            <div
              role="alert"
              className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-[13px] font-semibold text-amber-900"
            >
              <Clock3 size={18} className="shrink-0" />
              O delivery deste restaurante está temporariamente pausado no momento.
            </div>
          )}

          {visibleCategories.length === 0 ? (
            <div className="empty-state flex flex-col items-center justify-center gap-3 py-20">
              <UtensilsCrossed size={24} className="text-[#8a968b]" />
              <p className="text-[14px] font-semibold text-[#3f5044]">
                {searchQuery
                  ? `Nenhum item encontrado para “${searchQuery}”.`
                  : "Nenhum produto disponível no momento."}
              </p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-[12px] font-bold underline"
                  style={{ color: accent }}
                >
                  Limpar busca
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-10">
              {visibleCategories.map((category) => {
                const items = filteredProducts.filter((p) => p.category === category);
                return (
                  <section key={category}>
                    <div className="mb-4 flex items-baseline gap-2">
                      <h2 className="font-['Manrope'] text-[22px] font-extrabold tracking-[-0.03em] text-[#1c2820]">
                        {category}
                      </h2>
                      <span className="text-[12px] font-semibold text-[#6b7a6f]">
                        {items.length} {items.length === 1 ? "item" : "itens"}
                      </span>
                    </div>
                    <div className="grid w-full min-w-0 grid-cols-1 gap-5 overflow-x-hidden md:grid-cols-2 lg:grid-cols-3">
                      {items.map((product) => (
                        <SocialProductCard
                          key={product.id}
                          product={product}
                          extraMedia={social.mediaMap[product.id]}
                          metrics={social.metricsMap[product.id]}
                          liked={social.likedIds.has(product.id)}
                          accent={accent}
                          inCart={qtyInCart(product.id)}
                          actionLabel="Adicionar"
                          soldOut={product.stockQty === 0}
                          lowStock={
                            product.stockQty !== null && product.stockQty > 0 && product.stockQty <= 5
                          }
                          onOpen={() => setSelectedProduct(product)}
                          onToggleLike={() => void social.toggleLike(product.id)}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Toast discreto ao adicionar item */}
      {addedToast && (
        <div
          role="status"
          className="fixed left-1/2 top-20 z-50 -translate-x-1/2 rounded-full bg-[#1b2b22] px-4 py-2.5 text-[12px] font-bold text-white shadow-xl"
        >
          ✓ {addedToast}
        </div>
      )}

      {/* Barra flutuante da sacola */}
      {cartCount > 0 && !drawerOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 pt-2 sm:pb-6">
          <button
            type="button"
            onClick={() => {
              setDrawerStep("cart");
              setDrawerOpen(true);
            }}
            className="mx-auto flex w-full max-w-xl items-center justify-between gap-4 rounded-2xl px-5 py-4 text-white shadow-[0_14px_38px_rgba(0,0,0,0.28)] transition-transform hover:-translate-y-0.5"
            style={{ background: accent }}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/20 text-[13px] font-extrabold">
                {cartCount}
              </span>
              <div className="text-left">
                <p className="text-[13px] font-extrabold leading-tight">Ver sacola</p>
                <p className="text-[11px] text-white/85">
                  {cartCount === 1 ? "1 item selecionado" : `${cartCount} itens selecionados`}
                </p>
              </div>
            </div>
            <span className="text-[15px] font-extrabold tabular-nums">{money(cartTotal)}</span>
          </button>
        </div>
      )}

      {/* Feed estilo Instagram Reels com gaveta inferior de adicionais/obs */}
      {selectedProduct && (
        <ReelsFeedModal
          products={filteredProducts}
          initialProductId={selectedProduct.id}
          restaurantName={restaurant.name}
          mediaMap={social.mediaMap}
          metricsMap={social.metricsMap}
          likedIds={social.likedIds}
          accent={accent}
          actionLabel="Adicionar"
          onClose={() => setSelectedProduct(null)}
          onToggleLike={(id) => void social.toggleLike(id)}
          onTrackView={social.trackView}
          renderSheet={(product, closeSheet) => (
            <DeliverySheetForm
              product={product}
              extras={menu.extras}
              accent={accent}
              onAdd={(item) => {
                addToCart(item);
                closeSheet();
              }}
            />
          )}
        />
      )}

      {/* Gaveta lateral da sacola + checkout */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Fechar sacola"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={drawerStep === "cart" ? "Sua sacola" : "Entrega e pagamento"}
            className="relative flex h-full w-full max-w-lg flex-col bg-[#f6f6f4] shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-[#e5e7e3] bg-white px-5 py-4">
              <div className="flex items-center gap-2.5">
                {drawerStep === "checkout" && (
                  <button
                    type="button"
                    aria-label="Voltar para a sacola"
                    onClick={() => setDrawerStep("cart")}
                    className="rounded-lg p-1.5 text-[#3c4d41] hover:bg-[#f2f5f0]"
                  >
                    <ArrowRight size={18} className="rotate-180" />
                  </button>
                )}
                <div>
                  <h2 className="font-['Manrope'] text-[17px] font-extrabold text-[#1c2820]">
                    {drawerStep === "cart" ? "Sua sacola" : "Entrega e pagamento"}
                  </h2>
                  <p className="text-[11px] text-[#55715a]">{restaurant.name}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-2 text-[#4c5e51] hover:bg-[#f2f5f0]"
              >
                <X size={20} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              {drawerStep === "cart" ? (
                cart.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 py-16 text-center">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#8a968b] shadow-sm">
                      <ShoppingBag size={28} />
                    </span>
                    <p className="text-[15px] font-bold text-[#1c2820]">Sua sacola está vazia</p>
                    <p className="max-w-xs text-[12px] text-[#55715a]">
                      Explore o cardápio e adicione seus pratos favoritos para pedir.
                    </p>
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      className="mt-2 rounded-xl px-5 py-3 text-[12px] font-extrabold text-white"
                      style={{ background: accent }}
                    >
                      Ver cardápio
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[#4b5c50]">
                        {cartCount} {cartCount === 1 ? "item" : "itens"}
                      </span>
                      <button
                        type="button"
                        onClick={resetCart}
                        className="text-[11px] font-bold text-[#8a4a3a] hover:underline"
                      >
                        Limpar sacola
                      </button>
                    </div>
                    <ul className="divide-y divide-[#eef0ec] overflow-hidden rounded-2xl border border-[#e6ebe4] bg-white">
                      {cart.map((item) => (
                        <li key={item.id} className="p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-[14px] font-bold text-[#1c2820]">{item.name}</p>
                              {item.extras.length > 0 && (
                                <p className="mt-0.5 text-[11px] text-[#55715a]">
                                  + {item.extras.join(", ")}
                                </p>
                              )}
                              {item.note && (
                                <p className="mt-0.5 text-[11px] italic text-[#6b7a6f]">
                                  “{item.note}”
                                </p>
                              )}
                            </div>
                            <strong className="shrink-0 text-[14px] font-extrabold tabular-nums text-[#1c2820]">
                              {money((item.price + item.extrasPrice) * item.quantity)}
                            </strong>
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <div className="inline-flex items-center gap-1 rounded-xl border border-[#e3e7e0] bg-[#f8f9f7] p-0.5">
                              <button
                                type="button"
                                aria-label={`Diminuir ${item.name}`}
                                onClick={() => changeQty(item.id, -1)}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[14px] font-bold text-[#3f5044] hover:bg-white"
                              >
                                −
                              </button>
                              <span className="w-7 text-center text-[12px] font-extrabold tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Aumentar ${item.name}`}
                                onClick={() => changeQty(item.id, 1)}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[14px] font-bold text-[#3f5044] hover:bg-white"
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeLine(item.id)}
                              className="text-[11px] font-bold text-[#a64b35] hover:underline"
                            >
                              Remover
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <div className="rounded-2xl border border-[#e6ebe4] bg-white p-4">
                      <div className="flex items-center justify-between text-[14px]">
                        <span className="text-[#55715a]">Subtotal</span>
                        <strong className="font-extrabold tabular-nums text-[#1c2820]">
                          {money(cartTotal)}
                        </strong>
                      </div>
                      <p className="mt-1 text-[11px] text-[#6b7a6f]">
                        A taxa de entrega é calculada no próximo passo conforme seu bairro.
                      </p>
                    </div>
                  </div>
                )
              ) : (
                <DeliveryAddressForm
                  restaurant={restaurant}
                  zones={deliveryZones}
                  settings={deliverySettings}
                  accent={accent}
                  cart={cart}
                  extras={menu.extras}
                  onOrderPlaced={() => {
                    resetCart();
                    setDrawerOpen(false);
                  }}
                />
              )}
            </div>

            {drawerStep === "cart" && cart.length > 0 && (
              <footer className="border-t border-[#e5e7e3] bg-white px-5 py-4">
                <button
                  type="button"
                  onClick={() => setDrawerStep("checkout")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-[14px] font-extrabold text-white shadow-md transition-transform hover:-translate-y-0.5"
                  style={{ background: accent }}
                >
                  Continuar para entrega · {money(cartTotal)} <ArrowRight size={16} />
                </button>
              </footer>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

// Card compacto horizontal (padrão iFood/Uber Eats)
function DeliveryProductCard({
  product,
  accent,
  inCart,
  onOpen,
}: {
  product: Product;
  accent: string;
  inCart: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-stretch justify-between gap-4 rounded-2xl border border-[#e6e9e3] bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#cfd6ca] hover:shadow-[0_10px_28px_rgba(20,30,24,0.08)]"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {product.popular && (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                style={{ background: accent }}
              >
                Mais pedido
              </span>
            )}
            {inCart > 0 && (
              <span className="rounded-full bg-[#eef5ea] px-2 py-0.5 text-[10px] font-extrabold text-[#215c36]">
                {inCart} na sacola
              </span>
            )}
          </div>
          <h3 className="mt-1 font-['Manrope'] text-[15px] font-extrabold leading-snug text-[#1c2820] group-hover:underline">
            {product.name}
          </h3>
          {product.description && (
            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[#55715a]">
              {product.description}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <Price
            price={product.price}
            compareAtPrice={product.compareAtPrice}
            className="text-[15px] font-extrabold tabular-nums"
            style={{ color: accent }}
          />
          <span
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white shadow-sm transition-transform group-hover:scale-110"
            style={{ background: accent }}
            aria-hidden="true"
          >
            <Plus size={16} strokeWidth={2.5} />
          </span>
        </div>
      </div>
      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-[#f1f3ef] sm:h-28 sm:w-28">
        {product.image ? (
          <img
            src={product.image}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[#9aa89b]">
            <UtensilsCrossed size={24} />
          </div>
        )}
      </div>
    </button>
  );
}

// Modal de personalização do produto (adicionais, observação e quantidade)
function DeliverySheetForm({
  product,
  extras,
  accent,
  onAdd,
}: {
  product: Product;
  extras: CatalogExtra[];
  accent: string;
  onAdd: (item: Omit<DeliveryCartItem, "id">) => void;
}) {
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const productExtras = extras.filter((extra) => extra.productIds.includes(product.id));
  const extrasPrice = selectedExtras.reduce(
    (sum, label) => sum + (productExtras.find((extra) => extra.label === label)?.price ?? 0),
    0,
  );
  const total = (product.price + extrasPrice) * qty;

  const toggleExtra = (label: string) =>
    setSelectedExtras((prev) =>
      prev.includes(label) ? prev.filter((e) => e !== label) : [...prev, label],
    );

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[12px] font-semibold text-[#55715a]">
          {product.category}
          {product.prepTimeMin ? ` · ~${product.prepTimeMin} min` : ""}
        </p>
        <Price
          price={product.price}
          compareAtPrice={product.compareAtPrice}
          className="text-[17px] font-extrabold tabular-nums"
          style={{ color: accent }}
        />
      </div>
      {product.description && (
        <p className="text-[13px] leading-relaxed text-[#55715a]">{product.description}</p>
      )}
      {productExtras.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-extrabold text-[#1c2820]">Adicionais</h4>
          <div className="divide-y divide-[#eef0ec] overflow-hidden rounded-2xl border border-[#e6ebe4]">
            {productExtras.map((extra) => (
              <label
                key={extra.label}
                className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[13px] transition hover:bg-[#f7f9f5]"
              >
                <span className="flex items-center gap-3 font-semibold text-[#1c2820]">
                  <input
                    type="checkbox"
                    checked={selectedExtras.includes(extra.label)}
                    onChange={() => toggleExtra(extra.label)}
                    className="h-4 w-4 rounded accent-[#1e4433]"
                  />
                  {extra.label}
                </span>
                <span className="font-bold text-[#55715a]">+{money(extra.price)}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <div>
        <label
          htmlFor={`delivery-note-${product.id}`}
          className="mb-1.5 block text-[13px] font-extrabold text-[#1c2820]"
        >
          Observação (opcional)
        </label>
        <textarea
          id={`delivery-note-${product.id}`}
          rows={2}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ex.: sem cebola, tirar pimenta, ponto da carne..."
          className="input-field w-full resize-none"
        />
      </div>
      <div className="flex items-center gap-3 pt-1">
        <div className="inline-flex items-center gap-1 rounded-xl border border-[#e3e7e0] bg-[#f7f8f6] p-1">
          <button
            type="button"
            aria-label="Diminuir quantidade"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[16px] font-bold text-[#1c2820] hover:bg-white"
          >
            −
          </button>
          <span className="w-8 text-center text-[14px] font-extrabold tabular-nums">{qty}</span>
          <button
            type="button"
            aria-label="Aumentar quantidade"
            onClick={() => setQty((q) => Math.min(99, q + 1))}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[16px] font-bold text-[#1c2820] hover:bg-white"
          >
            +
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            onAdd({
              productId: product.id,
              name: product.name,
              price: product.price,
              quantity: qty,
              note: note.trim(),
              extras: selectedExtras,
              extrasPrice,
            });
            setQty(1);
            setNote("");
            setSelectedExtras([]);
          }}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3.5 text-[14px] font-extrabold text-white shadow-md"
          style={{ background: accent }}
        >
          Adicionar · {money(total)}
        </button>
      </div>
    </div>
  );
}

// Formulário de endereço e pagamento
function DeliveryAddressForm({
  restaurant,
  zones,
  settings,
  accent,
  cart,
  extras,
  onOrderPlaced,
}: {
  restaurant: any;
  zones: any[];
  settings: any;
  accent: string;
  cart: DeliveryCartItem[];
  extras: CatalogExtra[];
  onOrderPlaced?: () => void;
}) {
  const mode: "delivery" = "delivery";
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [zone, setZone] = useState<string>("");
  const [cep, setCep] = useState("");
  const [address, setAddress] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [reference, setReference] = useState("");
  const [paymentType, setPaymentType] = useState<"online" | "cash">("online");
  const [changeFor, setChangeFor] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placedToken, setPlacedToken] = useState<string | null>(null);
  // A2: cupom de desconto no delivery. `couponApplied` guarda o desconto
  // confirmado pelo servidor (preview); o total final é recalculado no pedido.
  const [couponInput, setCouponInput] = useState("");
  const [couponApplied, setCouponApplied] = useState<{
    code: string;
    discountCents: number;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);

  const selectedZone = zones.find((z) => z.id === zone);
  const deliveryFee = selectedZone?.fee_cents ?? 0;
  const minOrder = Math.max(settings?.min_order_cents ?? 0, selectedZone?.min_order_cents ?? 0);
  const subtotal = deliveryCartTotal(cart);
  const subtotalCents = Math.round(subtotal * 100);
  const discountCents = couponApplied?.discountCents ?? 0;

  // Delivery é exclusivo para entrega (retirada no balcão fica em Caixa & mesas).

  // Máscara simples de telefone: (11) 99999-9999
  const formatPhone = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 11);
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10)
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  };

  const [cepError, setCepError] = useState<string | null>(null);

  // Busca CEP via ViaCEP
  const fetchCep = async (cepValue: string) => {
    const clean = cepValue.replace(/\D/g, "");
    if (clean.length !== 8) return;
    setCepError(null);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      if (!res.ok) throw new Error("cep_unavailable");
      const data = await res.json();
      if (data.erro) {
        setCepError("CEP não encontrado. Preencha o endereço manualmente.");
      } else {
        setAddress(data.logradouro || "");
        setComplement(data.bairro || "");
      }
    } catch {
      setCepError("Não foi possível consultar o CEP automaticamente. Preencha o endereço abaixo.");
    }
  };

  useEffect(() => {
    if (cep.length === 9) fetchCep(cep);
  }, [cep]);

  // A2: o desconto é validado contra o subtotal do momento. Se o carrinho
  // muda, o cupom aplicado é descartado (o servidor revalida de qualquer
  // forma ao criar o pedido - isto é só a prévia do cliente).
  useEffect(() => {
    setCouponApplied(null);
    setCouponError(null);
  }, [subtotalCents]);

  // A2: aplica o cupom usando a prévia anon `delivery_coupon_preview`.
  // Não grava nada; o desconto real é recalculado no servidor ao finalizar.
  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCouponError(null);
    setCouponChecking(true);
    try {
      const { previewDeliveryCoupon } = await import("./lib/realdata");
      const result = await previewDeliveryCoupon({
        restaurantId: restaurant.id,
        code,
        subtotalCents,
      });
      if (result.error || !result.discountCents) {
        setCouponApplied(null);
        setCouponError(result.error ?? "Cupom inválido para este pedido.");
        return;
      }
      setCouponApplied({ code: code.toUpperCase(), discountCents: result.discountCents });
    } catch {
      setCouponError("Não foi possível validar o cupom agora. Tente novamente.");
    } finally {
      setCouponChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // ---- validações do formulário (o servidor valida tudo de novo) ----
    if (!cart.length) {
      setError("Adicione itens ao carrinho antes de finalizar.");
      return;
    }
    const name = customerName.trim();
    if (name.length < 2) {
      setError("Informe seu nome.");
      return;
    }
    const phoneDigits = customerPhone.replace(/\D/g, "");
    if (phoneDigits.length < 10) {
      setError("Informe um telefone com DDD para a loja falar com você.");
      return;
    }
    if (mode === "delivery") {
      if (!zone) {
        setError("Escolha a região de entrega.");
        return;
      }
      if (!address.trim() || !number.trim()) {
        setError("Informe o endereço de entrega.");
        return;
      }
    }
    if (paymentType === "online" && !/^\S+@\S+\.\S+$/.test(customerEmail.trim())) {
      setError("Informe um e-mail válido para receber a confirmação do pagamento.");
      return;
    }

    setSubmitting(true);
    try {
      const items: OrderItem[] = cart.map((item) => ({
        id: item.id,
        productId: item.productId,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        extras: item.extras,
        note: item.note,
      }));
      // O front manda o LABEL do adicional; o id real é resolvido aqui para
      // que a RPC valide o vínculo com o produto (o preço, não).
      const extraCatalog = new Map(
        extras.map((extra) => [
          extra.label,
          { label: extra.label, price: extra.price, id: extra.id },
        ]),
      );

      const { createDeliveryOrder, startDeliveryCheckout } = await import("./lib/realdata");
      const result = await createDeliveryOrder({
        restaurantId: restaurant.id,
        zoneId: mode === "delivery" ? zone || null : null,
        customerName: name,
        customerPhone: phoneDigits,
        customerEmail: customerEmail.trim(),
        address:
          mode === "delivery"
            ? `${address}, ${number}${complement ? ` - ${complement}` : ""}${reference ? ` (${reference})` : ""}`
            : null,
        lat: null,
        lng: null,
        items,
        extraCatalog,
        paymentType,
        deliveryType: mode,
        changeForCents:
          paymentType === "cash" && changeFor
            ? Math.round(parseFloat(changeFor.replace(",", ".")) * 100)
            : undefined,
        couponCode: couponApplied?.code,
      });

      if (result.error) {
        setError(result.error);
        setSubmitting(false);
        return;
      }
      const trackingToken = result.trackingToken;
      const orderId = result.orderId;
      if (!trackingToken || !orderId) {
        setError("Não foi possível registrar o pedido. Tente novamente.");
        setSubmitting(false);
        return;
      }

      // O pedido já existe no banco: o carrinho cumpriu o papel dele.
      onOrderPlaced?.();

      if (paymentType === "online") {
        const checkout = await startDeliveryCheckout({
          orderId,
          trackingToken,
          email: customerEmail.trim(),
          returnUrl: `${window.location.origin}${deliveryTrackPath(trackingToken)}`,
        });
        if (checkout.error || !checkout.initPoint) {
          setPlacedToken(trackingToken);
          setError(
            checkout.error ??
              "Pagamento online indisponível no momento. Seu pedido foi registrado - fale com a loja.",
          );
          setSubmitting(false);
          return;
        }
        window.location.href = checkout.initPoint;
        return;
      }

      window.location.href = deliveryTrackPath(trackingToken);
    } catch {
      setError("Erro ao processar o pedido. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
        <h4 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Seus dados</h4>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="block text-[12px] font-bold text-[#354e3b]">
              <span className="flex items-center gap-2">
                <ChefHat size={14} /> Nome
              </span>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Como podemos te chamar?"
                autoComplete="name"
                className="input-field mt-2 w-full"
              />
            </label>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#354e3b]">
              <span className="flex items-center gap-2">
                <Phone size={14} /> Telefone
              </span>
              <input
                type="tel"
                inputMode="numeric"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(formatPhone(e.target.value))}
                placeholder="(11) 99999-9999"
                autoComplete="tel"
                className="input-field mt-2 w-full"
              />
            </label>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-[#354e3b]">
              <span className="flex items-center gap-2">
                <Mail size={14} /> E-mail {paymentType !== "online" ? "(opcional)" : ""}
              </span>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="voce@email.com"
                autoComplete="email"
                className="input-field mt-2 w-full"
              />
            </label>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-[#55715a]">
          {paymentType === "online"
            ? "O e-mail é usado para a confirmação do pagamento online."
            : "No pagamento na entrega, o e-mail é opcional."}
        </p>
      </div>

      {mode === "delivery" && (
        <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
          <h4 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Endereço de entrega</h4>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="block text-[12px] font-bold text-[#354e3b]">
                <span className="flex items-center gap-2">
                  <MapPin size={14} /> CEP
                </span>
                <input
                  type="text"
                  value={cep}
                  onChange={(e) => setCep(e.target.value)}
                  placeholder="00000-000"
                  className="input-field mt-2 w-full"
                  maxLength={9}
                />
              </label>
              {cepError && (
                <p role="status" className="mt-1.5 text-[11px] font-medium text-[#9a6c11]">
                  {cepError}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[12px] font-bold text-[#354e3b]">
                <span className="flex items-center gap-2">
                  <MapPin size={14} /> Endereço
                </span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Rua, Avenida, etc."
                  className="input-field mt-2 w-full"
                />
              </label>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-[#354e3b]">
                <span className="flex items-center gap-2">
                  <Mail size={14} /> Número
                </span>
                <input
                  type="text"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder="123"
                  className="input-field mt-2 w-full"
                />
              </label>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-[#354e3b]">
                <span className="flex items-center gap-2">
                  <Building2 size={14} /> Complemento
                </span>
                <input
                  type="text"
                  value={complement}
                  onChange={(e) => setComplement(e.target.value)}
                  placeholder="Apto, Bloco, Casa..."
                  className="input-field mt-2 w-full"
                />
              </label>
            </div>
            <div className="md:col-span-2">
              <label className="block text-[12px] font-bold text-[#354e3b]">
                <span className="flex items-center gap-2">
                  <FileText size={14} /> Referência
                </span>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Próximo à padaria, portão azul, etc."
                  className="input-field mt-2 w-full"
                />
              </label>
            </div>
          </div>
          {zones.length > 0 && (
            <div className="mt-4">
              <label className="block text-[12px] font-bold text-[#354e3b] mb-2">
                <span className="flex items-center gap-2">
                  <MapPin size={14} /> Bairro/Zona
                </span>
              </label>
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                className="input-field w-full"
              >
                <option value="">Selecione a zona</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} - Taxa: {money(z.fee_cents / 100)} | Mínimo:{" "}
                    {money(z.min_order_cents / 100)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
        <h4 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Pagamento</h4>
        <div className="flex gap-3">
          <label
            className={`flex-1 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${paymentType === "online" ? "border-[#1e4433] bg-[#1e4433] text-white" : "border-[#e3e9df] text-[#55715a] hover:border-[#c5d3b8]"}`}
          >
            <input
              type="radio"
              name="payment"
              value="online"
              checked={paymentType === "online"}
              onChange={() => setPaymentType("online")}
              className="sr-only"
            />
            <CreditCard size={20} />
            <span className="font-bold">Online (Mercado Pago)</span>
          </label>
          <label
            className={`flex-1 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${paymentType === "cash" ? "border-[#1e4433] bg-[#1e4433] text-white" : "border-[#e3e9df] text-[#55715a] hover:border-[#c5d3b8]"}`}
          >
            <input
              type="radio"
              name="payment"
              value="cash"
              checked={paymentType === "cash"}
              onChange={() => setPaymentType("cash")}
              className="sr-only"
            />
            <Wallet size={20} />
            <span className="font-bold">Dinheiro na entrega</span>
          </label>
        </div>
        {paymentType === "cash" && (
          <div className="mt-4">
            <label className="block text-[12px] font-bold text-[#354e3b] mb-2">
              <span className="flex items-center gap-2">
                <RotateCcw size={14} /> Troco para (opcional)
              </span>
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={changeFor}
              onChange={(e) => setChangeFor(e.target.value)}
              placeholder="Ex: 50.00"
              className="input-field w-full"
            />
          </div>
        )}
      </div>

      {/* A2: cupom de desconto */}
      <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
        <label
          className="mb-2 block text-[12px] font-bold text-[#1f3b2a]"
          htmlFor="delivery-coupon"
        >
          Cupom de desconto
        </label>
        {couponApplied ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#cfe6d6] bg-[#eef7f0] px-3 py-2.5">
            <span className="flex items-center gap-2 text-[13px] font-bold text-[#2d6a4f]">
              <Tag size={15} /> {couponApplied.code} · −{money(couponApplied.discountCents / 100)}
            </span>
            <button
              type="button"
              onClick={() => {
                setCouponApplied(null);
                setCouponInput("");
                setCouponError(null);
              }}
              className="text-[12px] font-bold text-[#8a4a3a] underline"
            >
              remover
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              id="delivery-coupon"
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="Ex: BEMVINDO10"
              className="input-field flex-1"
              autoCapitalize="characters"
            />
            <button
              type="button"
              onClick={() => void applyCoupon()}
              disabled={couponChecking || !couponInput.trim()}
              className="rounded-xl border border-[#cfe0d3] bg-[#f3f8f0] px-4 text-[13px] font-bold text-[#2d6a4f] transition hover:bg-[#e7f1e2] disabled:opacity-50"
            >
              {couponChecking ? "..." : "Aplicar"}
            </button>
          </div>
        )}
        {couponError && (
          <p className="mt-2 text-[12px] font-semibold text-[#ba604d]">{couponError}</p>
        )}
      </div>

      <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
        <h4 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Resumo</h4>
        <div className="space-y-2 text-[13px]">
          <div className="flex justify-between text-[#7b887e]">
            <span>Itens ({deliveryCartCount(cart)})</span>
            <span>{money(subtotal)}</span>
          </div>
          {discountCents > 0 && (
            <div className="flex justify-between font-semibold text-[#3d8b5f]">
              <span>Desconto {couponApplied ? `(${couponApplied.code})` : ""}</span>
              <span>− {money(discountCents / 100)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#7b887e]">
            <span>Taxa de entrega</span>
            <span>{mode === "delivery" && selectedZone ? money(deliveryFee / 100) : "Grátis"}</span>
          </div>
          {minOrder > 0 && subtotal * 100 < minOrder && (
            <p className="rounded-lg bg-[#fff4e8] px-3 py-2 text-[12px] font-semibold text-[#9a6c11]">
              Pedido mínimo de {money(minOrder / 100)} para esta região.
            </p>
          )}
          <div className="flex justify-between border-t border-[#e4e9e0] pt-2 text-[15px] font-extrabold text-[#1f3b2a]">
            <span>Total estimado</span>
            <span>
              {money(
                Math.max(subtotal - discountCents / 100, 0) +
                  (mode === "delivery" ? deliveryFee / 100 : 0),
              )}
            </span>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-[#55715a]">
          O valor final é recalculado pelo restaurante com o cardápio do momento.
        </p>
      </div>

      <p className="rounded-xl border border-[#e6ebe4] bg-[#f7f9f5] px-4 py-3 text-[11px] leading-5 text-[#55715a]">
        Seus dados serão compartilhados com <strong>{restaurant.name}</strong> (controlador) apenas
        para processar, preparar e entregar este pedido. Saiba mais na{" "}
        <a
          href="/privacidade"
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold underline"
        >
          Política de Privacidade
        </a>
        .
      </p>

      {error && (
        <div className="rounded-xl border border-[#f0d6c9] bg-[#fff1ed] px-4 py-3 text-[12px] font-semibold text-[#ba604d]">
          {error}
          {placedToken && (
            <a
              href={deliveryTrackPath(placedToken)}
              className="mt-2 block font-bold text-[#8a4a3a] underline"
            >
              Acompanhar meu pedido
            </a>
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl py-4 text-[14px] font-extrabold transition-transform hover:-translate-y-0.5 disabled:opacity-60"
        style={{ background: accent, color: "white" }}
      >
        {submitting ? "Finalizando..." : `Finalizar pedido`}
      </button>
    </form>
  );
}

// ============================================================
// Fase 3: DeliveryTrackPage - Acompanhamento do pedido
// ============================================================
function DeliveryTrackPage({ token, go }: { token: string; go: Props["go"] }) {
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchOrder = async () => {
      setLoading(true);
      try {
        const result = await import("./lib/realdata").then(({ trackDeliveryOrder }) =>
          trackDeliveryOrder(token),
        );
        if (result.error) {
          setError(result.error);
          setOrder(null);
        } else {
          setOrder(result);
        }
      } catch {
        setError("Erro ao buscar o pedido.");
      } finally {
        setLoading(false);
      }
    };
    fetchOrder();
    const interval = setInterval(fetchOrder, 15000); // Poll a cada 15s
    return () => clearInterval(interval);
  }, [token]);

  const statusOrder = [
    { key: "received", label: "Recebido", icon: Package },
    { key: "confirmed", label: "Confirmado", icon: CheckCircle },
    { key: "preparing", label: "Preparando", icon: ChefHat },
    { key: "ready", label: "Pronto", icon: CheckCircle2 },
    { key: "dispatched", label: "Saiu para entrega", icon: Truck },
    { key: "delivered", label: "Entregue", icon: CheckCircle2 },
    { key: "cancelled", label: "Cancelado", icon: XCircle },
  ] as const;

  const currentIndex = order ? statusOrder.findIndex((s) => s.key === order.status) : -1;

  if (loading)
    return (
      <div className="mx-auto flex min-h-[60vh] flex-col items-center justify-center px-5 text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-[#e3e9df] border-t-[accent]" />
        <p className="mt-4 text-[13px] text-[#8a968b]">Carregando seu pedido...</p>
      </div>
    );

  if (error || !order)
    return (
      <div className="mx-auto flex min-h-[60vh] flex-col items-center justify-center px-5 text-center">
        <XCircle className="text-[72px] text-[#c8dabb]" />
        <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">Pedido não encontrado</h1>
        <p className="mt-3 text-[13px] leading-6 text-[#849287]">
          {error || "Este link de acompanhamento é inválido ou expirou."}
        </p>
        <button onClick={() => go("/")} className="btn-primary mt-7">
          Voltar ao início <ArrowRight size={16} />
        </button>
      </div>
    );

  return (
    <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
      <header className="sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[76px] items-center justify-between gap-4 px-5 md:px-8">
          <button onClick={() => go("/")} className="flex items-center gap-2">
            <ArrowRight size={20} />
            <span className="text-[20px] font-extrabold tracking-[-0.05em] text-[#1e4433]">
              QR Mesa <span className="text-[#8dbf4c]">Cardápio</span>
            </span>
          </button>
        </div>
      </header>
      <main className="mx-auto px-5 py-8 md:px-8">
        <div className="mx-auto max-w-[520px]">
          <div className="mb-6 text-center">
            <span className="eyebrow" style={{ color: "#1e4433" }}>
              ACOMPANHAMENTO
            </span>
            <h1 className="mt-2 text-[30px] font-extrabold tracking-tight text-[#1e3d2c]">
              Pedido{" "}
              <span className="font-mono text-[#1e4433]">#{order.order_id?.slice(0, 8)}</span>
            </h1>
            <p className="mt-2 text-[13px] text-[#55715a]">
              {order.customer_name} • {order.customer_phone}
            </p>
            {order.prep_time_min > 0 &&
              order.status !== "delivered" &&
              order.status !== "cancelled" && (
                <p className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#eef4ea] px-3.5 py-1.5 text-[12px] font-bold text-[#2d6a4f]">
                  <Clock3 size={14} /> Tempo estimado: ~{order.prep_time_min} min
                </p>
              )}
          </div>

          {/* Timeline */}
          <div className="relative mb-8">
            <div className="absolute left-[18px] top-0 bottom-0 w-0.5 bg-[#e3e9df]" />
            {statusOrder.map((step, idx) => {
              const isCompleted = idx <= currentIndex;
              const isCurrent = idx === currentIndex;
              return (
                <div key={step.key} className="relative flex items-start gap-4">
                  <div
                    className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 transition ${isCompleted ? `bg-[#1e4433] border-[#1e4433] text-white` : "bg-white border-[#e3e9df] text-[#c5d3b8]"} ${isCurrent ? "animate-pulse ring-4 ring-[#1e4433]/20" : ""}`}
                    style={{ zIndex: 1 }}
                  >
                    <step.icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <p
                      className={`font-bold ${isCompleted ? "text-[#1e3d2c]" : "text-[#8a968b]"} ${isCurrent ? "text-[15px]" : "text-[13px]"}`}
                    >
                      {step.label}
                    </p>
                    {order[
                      step.key === "confirmed"
                        ? "confirmed_at"
                        : step.key === "preparing"
                          ? "ready_at"
                          : step.key === "dispatched"
                            ? "dispatched_at"
                            : step.key === "delivered"
                              ? "delivered_at"
                              : step.key === "cancelled"
                                ? "cancelled_at"
                                : "created_at"
                    ] && (
                      <p className="text-[11px] text-[#8a968b]">
                        {new Date(
                          order[
                            step.key === "confirmed"
                              ? "confirmed_at"
                              : step.key === "preparing"
                                ? "ready_at"
                                : step.key === "dispatched"
                                  ? "dispatched_at"
                                  : step.key === "delivered"
                                    ? "delivered_at"
                                    : step.key === "cancelled"
                                      ? "cancelled_at"
                                      : "created_at"
                          ],
                        ).toLocaleString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                          day: "2-digit",
                          month: "2-digit",
                        })}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detalhes do pedido */}
          <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
            <h3 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Detalhes</h3>
            <dl className="divide-y divide-[#edf0eb]">
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[12px] font-semibold text-[#8a958c]">Tipo</dt>
                <dd className="text-[15px] font-extrabold text-[#26432f] capitalize">
                  {order.payment_type}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[12px] font-semibold text-[#8a958c]">Pagamento</dt>
                <dd className="text-[15px] font-extrabold text-[#26432f] capitalize">
                  {order.payment_status}
                </dd>
              </div>
              {order.zone_name && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[12px] font-semibold text-[#8a958c]">Zona</dt>
                  <dd className="text-[15px] font-extrabold text-[#26432f]">{order.zone_name}</dd>
                </div>
              )}
              {order.address && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[12px] font-semibold text-[#8a958c]">Endereço</dt>
                  <dd className="text-[15px] font-extrabold text-[#26432f]">{order.address}</dd>
                </div>
              )}
              {order.discount_cents > 0 && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[12px] font-semibold text-[#8a958c]">
                    Desconto{order.coupon_code ? ` (${order.coupon_code})` : ""}
                  </dt>
                  <dd className="text-[15px] font-extrabold text-[#3d8b5f]">
                    − {money(order.discount_cents / 100)}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[12px] font-semibold text-[#8a958c]">Total</dt>
                <dd className="text-[15px] font-extrabold" style={{ color: "#1e4433" }}>
                  {money((order.total_cents ?? 0) / 100)}
                </dd>
              </div>
              {order.prep_time_min > 0 && order.status !== "delivered" && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[12px] font-semibold text-[#8a958c]">Tempo estimado</dt>
                  <dd className="text-[15px] font-extrabold text-[#26432f]">
                    ~{order.prep_time_min} min
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {order.status !== "delivered" && order.status !== "cancelled" && (
            <div className="mt-6 text-center">
              <p className="text-[13px] text-[#8a968b]">
                Atualizamos esta página automaticamente a cada 15 segundos.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

// Estado do banner de retorno do checkout: nulo = sem sessão (ou o
// parâmetro não é um retorno de verdade) → copy estática de sempre;
// "verificando" = chamada em voo; "pronto" = outcome do plans-verify.
type VerifyBanner = null | { phase: "verificando" } | { phase: "pronto"; outcome: VerifyOutcome };

export default function PublicSite({ path, go, products, authApi, purchase }: Props) {
  const [mobileMenu, setMobileMenu] = useState(false);
  // Título/canonical por rota da plataforma (SEO 2026-10-23). Rotas de
  // restaurante ficam com o RestaurantPage (nome real); rota desconhecida
  // devolve null e o head do build permanece.
  usePageMeta(path);
  const isAuth =
    path === "/login" ||
    path === "/cadastro" ||
    path === "/esqueci-senha" ||
    path === "/redefinir-senha";
  const menuRoute = parsePublicRoute(path);
  const realMenuSlug =
    menuRoute && menuRoute.mode === "menu" && menuRoute.slug !== DEMO_SLUG ? menuRoute.slug : null;
  const deliverySlug =
    menuRoute && menuRoute.mode === "delivery" && menuRoute.slug !== DEMO_SLUG
      ? menuRoute.slug
      : null;
  const deliveryTrackToken =
    menuRoute && menuRoute.mode === "deliveryTrack" ? menuRoute.slug : null;
  // Fase 4: retorno do checkout do Mercado Pago (back_url de plans-checkout).
  // O auto_return só dispara depois do pagamento aprovado; sem esse parâmetro
  // a landing fica exatamente como sempre esteve.
  const checkoutReturn = new URLSearchParams(window.location.search).get("assinatura");

  // Reconciliação sob demanda (spec 2026-10-17): com retorno do checkout e
  // sessão, o banner CONSULTA o plans-verify em vez de prometer "aprovado"
  // cegamente - o auto_return chega mesmo quando o webhook não processou.
  // Sem sessão → copy estático de sempre; sem clique não há chamada.
  const { session, ready: sessionReady } = useSession();
  const [banner, setBanner] = useState<VerifyBanner>(() =>
    checkoutReturn === "retorno" ? { phase: "verificando" } : null,
  );
  const autoVerifyStarted = useRef(false);
  useEffect(() => {
    if (checkoutReturn !== "retorno" || !sessionReady) return;
    if (!session) {
      setBanner(null); // sem sessão → texto estático de hoje
      return;
    }
    if (autoVerifyStarted.current) return; // StrictMode/dupla montagem → 1 chamada
    autoVerifyStarted.current = true;
    setBanner({ phase: "verificando" });
    void verifySubscription().then((result) =>
      // modo "all" (sem restaurantId): o servidor acha as lojas donas do caller
      setBanner({ phase: "pronto", outcome: result.outcome }),
    );
  }, [checkoutReturn, sessionReady, session]);

  // Texto/tom do banner. Null = sem sessão (ou não-retorno): mantém a copy
  // estática de sempre; "verificando" promete só a espera; "pronto" é o
  // contrato literal da §4. Tom de erro espelha o checkoutError do Settings.
  const bannerOutcome = banner?.phase === "pronto" ? banner.outcome : null;
  const bannerText =
    banner === null
      ? "Pagamento aprovado! Sua assinatura está ativa. Se o painel ainda mostrar o teste, recarregue a página."
      : banner.phase === "verificando"
        ? "Confirmando seu pagamento com o Mercado Pago…"
        : verifyMessage(banner.outcome);
  const bannerIsSuccess = bannerOutcome === null || verifyTone(bannerOutcome) === "success";

  // Página do restaurante: header da empresa (logo + nome), sem "Entrar" /
  // "Começar grátis" e sem o footer da plataforma.
  if (realMenuSlug)
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <RestaurantPage slug={realMenuSlug} go={go} />
      </div>
    );

  // Fase 3: Delivery próprio
  if (deliverySlug)
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <DeliveryPage slug={deliverySlug} go={go} />
      </div>
    );

  // Fase 3: Tracking de delivery (token no slug)
  if (deliveryTrackToken)
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <DeliveryTrackPage token={deliveryTrackToken} go={go} />
      </div>
    );

  return (
    <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
      <header className="sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[76px] items-center justify-between gap-4 px-5 md:px-8">
          <Brand go={go} />
          <nav className="hidden items-center gap-8 md:flex" aria-label="Navegação do site">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                go("/");
              }}
              className={`text-[14px] font-semibold hover:text-[#2c6c42] ${
                path === "/" ? "text-[#25543a]" : "text-[#55715a]"
              }`}
            >
              Início
            </a>
            <a
              href={menuPath}
              onClick={(e) => {
                e.preventDefault();
                go(menuPath);
              }}
              className={`text-[14px] font-semibold hover:text-[#2c6c42] ${
                path === menuPath ? "text-[#25543a]" : "text-[#55715a]"
              }`}
            >
              Cardápio demo
            </a>
            <a
              href="/planos"
              onClick={(e) => {
                e.preventDefault();
                go("/planos");
              }}
              className={`text-[14px] font-semibold hover:text-[#2c6c42] ${
                path === "/planos" ? "text-[#25543a]" : "text-[#55715a]"
              }`}
            >
              Planos e preços
            </a>
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                go("/login");
              }}
              className="px-3 py-2 text-[14px] font-bold text-[#3b5b42] hover:text-[#193b29]"
            >
              Entrar
            </a>
            <button onClick={() => go("/cadastro")} className="btn-primary">
              Começar grátis <ArrowRight size={15} />
            </button>
          </div>
          <button
            className="rounded-lg p-2 text-[#274632] md:hidden"
            onClick={() => setMobileMenu(!mobileMenu)}
            aria-label={mobileMenu ? "Fechar menu" : "Abrir menu"}
          >
            {mobileMenu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {mobileMenu && (
          <nav
            className="flex flex-col gap-1 border-t border-[#edf0e9] bg-white px-5 py-4 md:hidden"
            aria-label="Menu mobile"
          >
            {[
              { label: "Início", url: "/" },
              { label: "Cardápio demo", url: menuPath },
              { label: "Planos e preços", url: "/planos" },
              { label: "Entrar", url: "/login" },
              { label: "Criar conta", url: "/cadastro" },
            ].map((item) => (
              <a
                key={item.url}
                href={item.url}
                onClick={(e) => {
                  e.preventDefault();
                  go(item.url);
                  setMobileMenu(false);
                }}
                className="rounded-lg px-3 py-3 text-left text-[13px] font-semibold text-[#42624b] hover:bg-[#eff5ec]"
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main id="conteudo" tabIndex={-1}>
        {path === "/" ? (
          <Home go={go} products={products} purchase={purchase} />
        ) : path === "/planos" ? (
          <>
            <div className="bg-[#1e4433] px-5 py-16 text-center text-white">
              <p className="text-[11px] font-bold tracking-[0.18em] text-[#c8f179]">
                PLANOS E PREÇOS
              </p>
              <h1 className="mt-3 font-['Manrope'] text-[38px] font-extrabold tracking-[-0.06em] sm:text-[50px]">
                Cresça no seu ritmo.
              </h1>
              <p className="mt-3 text-[13px] text-white/65">
                O plano certo para transformar cada mesa em uma boa experiência.
              </p>
            </div>
            {checkoutReturn === "retorno" && (
              <p
                role="status"
                className={`mx-auto mb-8 max-w-[560px] rounded-xl border px-4 py-3 text-center text-[13px] font-semibold ${
                  bannerIsSuccess
                    ? "border-[#cfe3c3] bg-[#edf7e9] text-[#3e774a]"
                    : "border-[#f0d6c9] bg-[#fff1ed] text-[#ba604d]"
                }`}
              >
                {bannerText}
              </p>
            )}
            <Plans go={go} purchase={purchase} />
            <div className="mx-auto px-5 pb-20">
              <h2 className="section-title mb-5">Perguntas frequentes</h2>
              {[
                {
                  q: "Preciso instalar algum aplicativo?",
                  a: "Não. O cliente acessa o cardápio direto do navegador ao escanear o QR Code da mesa.",
                },
                {
                  q: "Existe taxa por pedido?",
                  a: "Não. Os planos apresentados têm mensalidade fixa e não cobram comissão sobre pedidos.",
                },
                {
                  q: "Posso trocar de plano?",
                  a: "Sim. Na operação comercial, a mudança de plano pode ser solicitada conforme as condições de contratação.",
                },
              ].map((item) => (
                <details
                  key={item.q}
                  className="mb-3 rounded-xl border border-[#e3ebe0] bg-white p-5"
                >
                  <summary className="cursor-pointer text-[13px] font-bold text-[#314a37]">
                    {item.q}
                  </summary>
                  <p className="mt-3 text-[12px] leading-6 text-[#55715a]">{item.a}</p>
                </details>
              ))}
            </div>
          </>
        ) : path === menuPath ? (
          <PublicMenu go={go} products={products} />
        ) : isAuth ? (
          <Auth
            key={path}
            go={go}
            mode={
              path === "/cadastro"
                ? "signup"
                : path === "/esqueci-senha"
                  ? "forgot"
                  : path === "/redefinir-senha"
                    ? "reset"
                    : "login"
            }
            authApi={authApi}
          />
        ) : path === "/termos" || path === "/privacidade" || path === "/reembolso" ? (
          <Legal path={path} go={go} />
        ) : (
          <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
            <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#55715a]">404</span>
            <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">
              {path === "/404" || path.startsWith("/mesa/")
                ? "Essa mesa não foi encontrada."
                : "Essa página não foi encontrada."}
            </h1>
            <p className="mt-3 text-[13px] leading-6 text-[#55715a]">
              {path === "/404" || path.startsWith("/mesa/")
                ? "O endereço pode estar incorreto ou a mesa não está ativa. Volte ao início ou peça ajuda à equipe do restaurante."
                : "Confira o endereço ou volte ao início para continuar explorando."}
            </p>
            <button onClick={() => go("/")} className="btn-primary mt-7">
              Voltar ao início <ArrowRight size={16} />
            </button>
          </div>
        )}
      </main>
      <footer className="bg-[#1e4433] text-white">
        <div className="mx-auto grid gap-10 px-5 py-14 md:grid-cols-[1.5fr_1fr_1fr] md:px-8">
          <div>
            <Brand go={go} light />
            <p className="mt-4 max-w-[290px] text-[12px] leading-6 text-white/80">
              Mais tempo para servir bem. Mais motivos para voltar. A tecnologia certa ao redor da
              mesa.
            </p>
            {hasCompanyInfo && (
              <p className="mt-3 max-w-[320px] text-[11px] leading-5 text-white/80">
                {COMPANY_INFO.name} · CNPJ {COMPANY_INFO.cnpj}
                <br />
                {COMPANY_INFO.address} · {COMPANY_INFO.contactEmail}
              </p>
            )}
          </div>
          <div>
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.14em] text-[#c8f179]">
              Explore
            </p>
            <div className="flex flex-col items-start gap-3">
              {[
                { label: "Página inicial", url: "/" },
                { label: "Cardápio demo", url: menuPath },
                { label: "Planos e preços", url: "/planos" },
                { label: "Área do restaurante", url: "/login" },
              ].map((item) => (
                <a
                  key={item.url}
                  href={item.url}
                  onClick={(e) => {
                    e.preventDefault();
                    go(item.url);
                  }}
                  className="text-[12px] text-white/80 hover:text-white"
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.14em] text-[#c8f179]">
              Informações
            </p>
            <div className="flex flex-col items-start gap-3">
              <a
                href="/termos"
                onClick={(e) => {
                  e.preventDefault();
                  go("/termos");
                }}
                className="text-[12px] text-white/80 hover:text-white"
              >
                Termos de Uso
              </a>
              <a
                href="/privacidade"
                onClick={(e) => {
                  e.preventDefault();
                  go("/privacidade");
                }}
                className="text-[12px] text-white/80 hover:text-white"
              >
                Política de Privacidade
              </a>
            </div>
          </div>
        </div>
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/15 px-5 py-6 text-[11px] text-white/80 md:px-8">
          <span>
            © {new Date().getFullYear()} {COMPANY_INFO.name || "QR Mesa Cardápio"} · Cardápio
            digital por QR Code
          </span>
          <span>Feito para bons encontros.</span>
        </div>
      </footer>
    </div>
  );
}
