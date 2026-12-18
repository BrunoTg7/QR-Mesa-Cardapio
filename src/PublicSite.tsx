import {
  ArrowRight,
  ArrowUpRight,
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
  MapPin,
  Mail,
  Menu,
  Package,
  Phone,
  QrCode,
  RotateCcw,
  Search,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { money, type Product, type CatalogExtra, type OrderItem } from "./data";
import Price from "./Price";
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
import { usePublicMenu, useSession } from "./lib/hooks";
import { verifySubscription } from "./lib/realdata";
import { isOpenNow } from "./lib/schedule";
import { usePageMeta } from "./lib/seo";
import { verifyMessage, verifyTone, type VerifyOutcome } from "./lib/subscription";
import { PLAN_MATRIX, planFeatureLabels } from "./lib/planMatrix";
import {
  DEMO_SLUG,
  parsePublicRoute,
  tableListPath,
  tableQrPath,
  deliveryPath,
  deliveryTrackPath,
} from "./lib/routes";
import PasswordFields from "./PasswordFields";
import { DEFAULT_THEME, fontLinkHref, themeVars, type ThemeSettings } from "./lib/theme";

// Compra pela landing (2026-10-18; checkout transparente 2026-10-23):
// presente só com sessão no App. Com `canAssinar` (dono e assinatura não
// ativa) os cards de preço viram "Assinar" e ABREM o PlanCheckoutModal
// (renderizado pelo App — cartão transparente; Pix/boleto vira redirect);
// sem permissão levam ao painel, e o visitante anônimo (purchase nulo)
// continua no "Começar teste gratuito".
export type LandingPurchase = {
  canAssinar: boolean;
  /** Loja do dono logado — o modal usa para assinar no Mercado Pago. */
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
const photo = "/images/restaurant.jpg";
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
    // A lista vem da matriz oficial (lib/planMatrix.ts) — o marketing não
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
  // Checkout por card (2026-10-18): um clique em voo trava os dois cards —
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
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={`relative flex flex-col rounded-[22px] border p-7 sm:p-9 ${
                plan.featured
                  ? "border-[#244b36] bg-[#1e4433] text-white shadow-[0_18px_50px_rgba(24,52,45,0.16)]"
                  : "border-[#e3e9df] bg-white text-[#253b2d]"
              }`}
            >
              {plan.featured && (
                <span className="absolute -top-3 right-7 rounded-full bg-[#c8f179] px-4 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#23422e]">
                  Mais escolhido
                </span>
              )}
              <p className="text-[15px] font-bold">{plan.name}</p>
              <p
                className={`mt-2 text-[12px] ${plan.featured ? "text-white/60" : "text-[#8d9a8e]"}`}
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
                    plan.featured ? "text-white/55" : "text-[#8d9a8e]"
                  }`}
                >
                  /mês
                </span>
              </div>
              <p
                className={`mt-2 text-[11px] ${
                  plan.featured ? "text-[#d7eca7]" : "text-[#718c66]"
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
          ))}
        </div>
        <p className="mt-7 text-center text-[11px] text-[#9aa59a]">
          Sem cartão de crédito para começar. Cancele quando quiser.
        </p>

        {/* MATRIZ DE RECURSOS (D5) — a mesma que o painel valida no servidor */}
        <div className="mx-auto mt-14 max-w-[860px] overflow-hidden rounded-[22px] border border-[#e3e9df] bg-white">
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
      </div>
    </section>
  );
}

function Home({ go, products, purchase }: MenuProps & Pick<Props, "purchase">) {
  return (
    <>
      <section className="relative overflow-hidden bg-[#17382a] text-white">
        <div className="pointer-events-none absolute -left-32 bottom-0 h-96 w-96 rounded-full border-[75px] border-white/[0.025]" />
        <div className="mx-auto grid min-h-[610px] items-center gap-12 px-5 pb-16 pt-16 md:px-8 lg:grid-cols-[0.92fr_1.08fr] lg:pb-24 lg:pt-20">
          <div className="relative z-10 max-w-[590px]">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#c8f179]/25 bg-[#c8f179]/10 px-3.5 py-2 text-[11px] font-bold text-[#d5f1ac]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#c8f179]" /> O futuro do atendimento já
              chegou
            </span>
            <h1 className="mt-7 font-['Manrope'] text-[43px] font-extrabold leading-[1.12] tracking-[-0.065em] sm:text-[58px] lg:text-[64px]">
              Seu restaurante mais ágil. Seus clientes mais{" "}
              <span className="text-[#c8f179]">felizes.</span>
            </h1>
            <p className="mt-6 max-w-[480px] text-[15px] leading-[1.8] text-white/65">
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
                className="flex items-center gap-2 rounded-xl border border-white/25 px-6 py-4 text-[13px] font-bold text-white hover:bg-white/10"
              >
                Ver cardápio público <ArrowUpRight size={16} />
              </button>
            </div>
            <p className="mt-5 flex items-center gap-2 text-[11px] text-white/45">
              <Check size={14} className="text-[#c8f179]" /> Sem cartão de crédito{" "}
              <span className="mx-1">·</span> Sem taxa por pedido
            </p>
          </div>
          <div className="relative mx-auto w-full max-w-[610px]">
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
                <p className="mt-0.5 text-[10px] text-[#94a094]">Mesa 04 · enviado à cozinha</p>
              </div>
            </div>
          </div>
        </div>
      </section>
      <div className="border-b border-[#e8ede5] bg-white">
        <div className="mx-auto grid gap-5 px-5 py-8 text-center sm:grid-cols-3 md:px-8">
          <div>
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">Zero</p>
            <p className="text-[11px] text-[#87958a]">downloads para seus clientes</p>
          </div>
          <div className="border-[#e9eee7] sm:border-x">
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">100%</p>
            <p className="text-[11px] text-[#87958a]">comanda organizada por mesa</p>
          </div>
          <div>
            <p className="text-[25px] font-extrabold tracking-[-0.05em] text-[#244b34]">0%</p>
            <p className="text-[11px] text-[#87958a]">comissão sobre os pedidos</p>
          </div>
        </div>
      </div>
      <section className="mx-auto px-5 py-20 md:px-8">
        <div className="mb-11 max-w-[620px]">
          <span className="eyebrow">DO QR À CONTA FECHADA</span>
          <h2 className="mt-3 font-['Manrope'] text-[32px] font-extrabold leading-tight tracking-[-0.06em] text-[#1f3b2a] md:text-[43px]">
            O jeito mais leve de fazer tudo acontecer.
          </h2>
          <p className="mt-3 text-[14px] leading-7 text-[#839187]">
            Mais autonomia para os clientes. Mais ritmo para a equipe. Mais controle para você.
          </p>
        </div>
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
          ].map((step) => (
            <div key={step.number} className="rounded-2xl border border-[#e6ebe3] bg-white p-7">
              <div className="flex items-start justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#edf5e8] text-[#41704a]">
                  <step.icon size={22} />
                </span>
                <span className="text-[12px] font-extrabold text-[#c2d5bc]">{step.number}</span>
              </div>
              <h3 className="mt-7 text-[17px] font-bold tracking-tight text-[#294332]">
                {step.title}
              </h3>
              <p className="mt-3 text-[12px] leading-6 text-[#87968a]">{step.body}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="bg-[#edf3e9] py-16">
        <div className="mx-auto flex flex-col items-center gap-8 px-5 md:flex-row md:justify-between md:px-8">
          <div>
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
          </div>
          <div className="flex gap-3">
            {products.slice(0, 2).map((product) => (
              <img
                key={product.id}
                src={product.image}
                alt={product.name}
                className="h-36 w-32 rounded-2xl object-cover shadow-lg sm:h-44 sm:w-40"
              />
            ))}
          </div>
        </div>
      </section>
      <Plans go={go} purchase={purchase} compact />
      <section className="bg-[#142f23] px-5 py-20 text-center text-white">
        <p className="text-[11px] font-bold tracking-[0.18em] text-[#c8f179]">
          PRONTO PARA COMEÇAR?
        </p>
        <h2 className="mx-auto mt-4 max-w-[650px] font-['Manrope'] text-[34px] font-extrabold leading-tight tracking-[-0.055em] md:text-[46px]">
          Mais tempo para cuidar do que realmente importa.
        </h2>
        <p className="mt-4 text-[13px] text-white/60">
          Comece a transformar a experiência do seu restaurante hoje.
        </p>
        <button
          onClick={() => go("/cadastro")}
          className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-bold text-[#1e4433] hover:bg-[#d8f8a0]"
        >
          Criar conta gratuita <ArrowRight size={16} />
        </button>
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
  demo = true,
  theme = "",
  banner = "",
  logo = "",
  showHero = true,
  style,
}: MenuProps & {
  name?: string;
  mesaPath?: string;
  demo?: boolean;
  theme?: string;
  banner?: string;
  logo?: string;
  showHero?: boolean;
  style?: ThemeSettings;
}) {
  const [category, setCategory] = useState("Todos");
  const [search, setSearch] = useState("");
  // Cor do restaurante; sem identidade salva, caí no verde da marca.
  const accentColor = theme || "#1e4433";
  const themeStyle = style ?? DEFAULT_THEME;
  const vars = themeVars(themeStyle, accentColor);
  const fontHref = fontLinkHref(themeStyle);
  // S4 (D12): chips de categoria derivam dos produtos que o cliente consegue
  // ver agora (disponível + janela de venda aberta), antes da seleção da
  // categoria e da busca — mesma regra do QR da mesa.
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
        <div
          className="relative h-[300px] overflow-hidden sm:h-[370px]"
          style={{ background: accentColor }}
        >
          <img
            src={banner || photo}
            alt={`Interior de ${name}`}
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(to right, ${accentColor}e6, ${accentColor}66, transparent)`,
            }}
          />
          <div className="relative mx-auto flex h-full flex-col justify-center px-5 text-white md:px-8">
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
          </div>
        </div>
      )}
      <div className="mx-auto px-5 py-12 md:px-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="eyebrow">ESCOLHA SEU FAVORITO</span>
            <h2 className="section-title mt-2">Nosso cardápio</h2>
          </div>
          <span className="flex items-center gap-2 rounded-full bg-[var(--soft-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--soft-fg)]">
            <Store size={14} /> {name}
          </span>
        </div>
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
        <div className="no-scrollbar mb-7 flex gap-2 overflow-x-auto pb-2">
          {categories.map((item) => (
            <button
              key={item}
              onClick={() => setCategory(item)}
              style={category === item ? { background: accentColor } : undefined}
              className={`rounded-full px-4 py-2.5 text-[11px] font-bold ${
                category === item
                  ? "text-white"
                  : "border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((product) => {
            // S4: sem botão de adicionar aqui, mas o cliente precisa enxergar
            // o mesmo estado que no QR — D9 (esgotado aparece) e D11 (escassez).
            const stock = product.stockQty;
            const soldOut = stock === 0;
            const lastUnits = stock !== null && stock > 0 && stock <= 5;
            return (
              <article
                key={product.id}
                className="overflow-hidden rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)]"
              >
                <div className="relative h-[220px]">
                  <img
                    src={product.image}
                    alt={product.name}
                    className={`h-full w-full object-cover ${soldOut ? "opacity-70 saturate-50" : ""}`}
                  />
                  {product.popular && (
                    <span className="absolute left-4 top-4 rounded-full bg-[var(--surface)] px-3 py-1.5 text-[10px] font-bold text-[var(--text)]">
                      Mais pedido
                    </span>
                  )}
                  {(soldOut || lastUnits) && (
                    <div className="absolute right-4 top-4 flex flex-col items-end gap-2">
                      {soldOut && (
                        <span className="rounded-full bg-[#fdecea] px-3 py-1.5 text-[10px] font-bold text-[#c4674c]">
                          Esgotado
                        </span>
                      )}
                      {lastUnits && (
                        <span className="rounded-full bg-[#fff8e8] px-3 py-1.5 text-[10px] font-bold text-[#8a6a20]">
                          Últimas {stock}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[16px] font-bold text-[var(--text)]">{product.name}</h3>
                    <Price
                      price={product.price}
                      compareAtPrice={product.compareAtPrice}
                      className="text-[14px] font-bold text-[var(--price)]"
                    />
                  </div>
                  <p className="mt-2 min-h-[44px] text-[12px] leading-5 text-[var(--muted)]">
                    {product.description}
                  </p>
                  <p className="mt-4 border-t border-[var(--card-border)] pt-4 text-[11px] font-semibold text-[var(--muted)]">
                    {product.category}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
        {visible.length === 0 && (
          <div className="empty-state">Nenhum item encontrado. Experimente outra busca.</div>
        )}
        <div
          className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-7 text-white"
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
              className="flex items-center gap-2 rounded-xl bg-[#c8f179] px-5 py-3 text-[12px] font-bold text-[#1e4433]"
            >
              Fazer pedido na mesa <ArrowRight size={16} />
            </button>
          ) : (
            demo && (
              <button
                onClick={() => go("/mesa")}
                className="flex items-center gap-2 rounded-xl bg-[#c8f179] px-5 py-3 text-[12px] font-bold text-[#1e4433]"
              >
                Escolher mesa <ArrowRight size={16} />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}

// Restaurante existe mas o cardápio está em rascunho: o QR impresso continua
// abrindo esta tela em vez de um 404 — quem já imprimiu não se perde.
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
            Estamos preparando este cardápio. Volte em breve — se você está na mesa, pergunte à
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
// grátis" e sem os links do site — quem chegou aqui veio pelo QR ou pelo link
// público, então a página é do restaurante, não da plataforma.
function RestaurantHeader({
  restaurant,
  accent,
  style,
  onMenu,
}: {
  restaurant: Restaurant;
  accent: string;
  style?: ThemeSettings;
  onMenu: () => void;
}) {
  const vars = style ? themeVars(style, accent) : undefined;
  const fontHref = style ? fontLinkHref(style) : null;
  return (
    <header
      className={
        vars ? "menu" : "sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md"
      }
      style={vars}
    >
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      <div className="mx-auto flex h-[76px] items-center justify-between gap-4 px-5 md:px-8">
        <span className="flex min-w-0 items-center gap-3">
          {restaurant.logo_url && (
            <img
              src={restaurant.logo_url}
              alt=""
              aria-hidden="true"
              className="h-11 w-11 shrink-0 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] object-contain p-1"
            />
          )}
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-extrabold leading-tight tracking-[-0.04em] text-[var(--text)]">
              {restaurant.name}
            </span>
            <span
              className="block text-[10px] font-bold uppercase tracking-[0.18em]"
              style={{ color: accent }}
            >
              Cardápio digital
            </span>
          </span>
        </span>
        <button onClick={onMenu} style={{ background: accent }} className="btn-primary shrink-0">
          Ver cardápio <ArrowRight size={15} />
        </button>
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
    // suspenso — distinguir os dois vaza que o restaurante existe.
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
  const about = restaurant.description.trim();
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
    ...(restaurant.address.trim() || restaurant.city
      ? [
          {
            icon: MapPin,
            label: "Endereço",
            value: restaurant.address.trim() || restaurant.city || "",
          },
        ]
      : []),
    ...(restaurant.phone.trim()
      ? [{ icon: Phone, label: "Telefone / WhatsApp", value: restaurant.phone.trim() }]
      : []),
  ];

  return (
    <>
      <RestaurantHeader
        restaurant={restaurant}
        accent={accent}
        style={style}
        onMenu={scrollToMenu}
      />
      <main>
        {!restaurant.published ? (
          <UnderConstruction restaurant={restaurant} go={go} />
        ) : (
          <>
            <section className="relative overflow-hidden" style={{ background: accent }}>
              <img
                src={restaurant.banner_url || photo}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full object-cover opacity-45"
              />
              <div
                className="absolute inset-0"
                style={{
                  background: `linear-gradient(to right, ${accent}f2, ${accent}a6, ${accent}59)`,
                }}
              />
              <div className="relative mx-auto flex min-h-[400px] flex-col justify-center px-5 py-16 md:px-8">
                {restaurant.logo_url && (
                  <img
                    src={restaurant.logo_url}
                    alt=""
                    aria-hidden="true"
                    className="mb-5 h-16 w-16 rounded-2xl bg-white object-contain p-1.5"
                  />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-bold tracking-[0.12em] text-white/85">
                    <UtensilsCrossed size={12} /> CARDÁPIO DIGITAL
                  </span>
                  {restaurant.city && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/85">
                      <MapPin size={13} /> {restaurant.city}
                    </span>
                  )}
                </div>
                <h1 className="mt-5 max-w-[760px] font-['Manrope'] text-[40px] font-extrabold leading-[1.04] tracking-[-0.06em] text-white sm:text-[56px]">
                  {restaurant.name}
                </h1>
                <p className="mt-4 max-w-[540px] text-[14px] leading-7 text-white/75">
                  Escolha sua mesa, monte o pedido e a cozinha recebe na hora. Tudo pelo celular,
                  sem baixar aplicativo.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <button
                    onClick={scrollToMenu}
                    className="rounded-xl bg-white px-6 py-4 text-[13px] font-extrabold transition-transform hover:-translate-y-0.5"
                    style={{ color: accent }}
                  >
                    Ver cardápio <ArrowRight size={16} />
                  </button>
                  {activeTables.length > 0 && (
                    <button
                      onClick={() => go(mesaPath)}
                      className="flex items-center gap-2 rounded-xl border border-white/30 px-6 py-4 text-[13px] font-bold text-white hover:bg-white/10"
                    >
                      Escolher mesa <ArrowUpRight size={16} />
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
                <h2 className="mt-3 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.055em] text-[#1f3b2a] md:text-[38px]">
                  Um lugar feito para <span style={{ color: accent }}>boas mesas</span>.
                </h2>
                <p className="mt-5 max-w-[640px] whitespace-pre-line text-[14px] leading-8 text-[#6f7f73]">
                  {about ||
                    `${restaurant.name}${
                      restaurant.city ? `, em ${restaurant.city}` : ""
                    }, recebe você com um cardápio digital direto na mesa: escolha os pratos, personalise como quiser e acompanhe o pedido do começo ao fim no celular.`}
                </p>
              </div>
              <div className="h-fit rounded-2xl border border-[#e6ebe4] bg-white p-6">
                <dl className="divide-y divide-[#edf0eb]">
                  {facts.map((fact) => (
                    <div
                      key={fact.label}
                      className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0"
                    >
                      <dt className="text-[12px] font-semibold text-[#8a958c]">{fact.label}</dt>
                      <dd className="text-[15px] font-extrabold text-[#26432f]">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>

            <section className="border-y border-[#e6ebe4] bg-white">
              <div className="mx-auto grid gap-7 px-5 py-12 sm:grid-cols-2 lg:grid-cols-3 md:px-8">
                {contact.map((item) => (
                  <div key={item.label} className="flex items-start gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ background: accent }}
                    >
                      <item.icon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9aa59a]">
                        {item.label}
                      </p>
                      <p className="mt-1.5 text-[14px] font-semibold leading-6 text-[#28392f]">
                        {item.value}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <div id="cardapio" className="scroll-mt-[76px]">
              <PublicMenu
                go={go}
                products={menu.products}
                name={restaurant.name}
                mesaPath={mesaPath}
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
    </>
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
      <div className="mx-auto grid items-stretch px-5  md:px-8 py-10 lg:grid-cols-2 lg:gap-14 lg:pb-16">
        <div className="flex flex-col justify-center">
          <button
            onClick={() => go("/")}
            className="mb-9 flex items-center gap-2 self-start text-[12px] font-semibold text-[#6b866e] hover:text-[#27563b]"
          >
            ← Voltar para o site
          </button>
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
                <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-5 text-[#7b8e7e]">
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
              <p className="text-center text-[11px] leading-5 text-[#97a398]">
                Autenticação segura. Seus dados pertencem a você.
              </p>
            </form>
          )}
          <div className="mt-6 flex max-w-[460px] items-center justify-between gap-4 text-[12px]">
            {mode === "login" && (
              <button
                onClick={() => go("/esqueci-senha")}
                className="text-[#929f93] hover:text-[#386848]"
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

const legal = {
  "/termos": {
    title: "Termos de Uso",
    subtitle: "Condições gerais para utilizar a plataforma QR Mesa Cardápio.",
    sections: [
      {
        title: "1. Sobre o serviço",
        text: "O QR Mesa Cardápio é uma plataforma de cardápio digital, pedidos por QR Code e gestão de mesas para estabelecimentos. O restaurante é responsável pelos produtos, preços, disponibilidade dos itens, atendimento e pela execução dos pedidos realizados no local. A plataforma apenas organiza e transmite essas informações.",
      },
      {
        title: "2. Cadastro e acesso",
        text: "O estabelecimento deve informar dados corretos e manter os acessos de sua equipe protegidos. Cada usuário recebe apenas as permissões da sua função (dono, gerente, cozinha ou caixa), e o responsável pelo cadastro responde pela guarda das credenciais de sua equipe.",
      },
      {
        title: "3. Planos, teste e pagamento",
        text: "O plano escolhido no cadastro tem período de teste de 7 dias, sem cartão. A partir daí, a assinatura é cobrada mensalmente pelo Mercado Pago: o pagamento é processado pelo próprio gateway e a plataforma não armazena dados de cartão. O cancelamento encerra as cobranças futuras e mantém o acesso até o fim do período já pago.",
      },
      {
        title: "4. Disponibilidade e suporte",
        text: "A plataforma é oferecida com esforço de disponibilidade contínua, mas depende de serviços de terceiros (hospedagem, banco de dados e gateway de pagamento). Manutenções programadas serão comunicadas com antecedência quando possível. Compromissos formais de disponibilidade e suporte constam do contrato de prestação de serviço.",
      },
      {
        title: "5. Cancelamento e responsabilidades",
        text: "O estabelecimento pode solicitar o cancelamento a qualquer momento, conforme as condições contratadas. A plataforma não se responsabiliza pelo preparo dos alimentos, pelo recebimento presencial, pela entrega, por eventual erro de preço cadastrado pelo estabelecimento ou por obrigações fiscais deste.",
      },
      {
        title: "6. Conteúdo do estabelecimento",
        text: "Textos, fotos, preços e descrições do cardápio são de responsabilidade do restaurante. É vedado cadastrar conteúdo ilegal, ofensivo ou que viole direitos de terceiros. A plataforma pode remover conteúdo que viole estes termos.",
      },
    ],
  },
  "/privacidade": {
    title: "Política de Privacidade",
    subtitle: "Como os dados são tratados em conformidade com a Lei nº 13.709/2018 (LGPD).",
    sections: [
      {
        title: "1. Controlador dos dados",
        text: "Para os dados dos clientes finais (pessoas que escaneiam o QR e fazem pedidos), o controlador é o próprio restaurante, que opera o estabelecimento e responde pelo atendimento. A QR Mesa Cardápio atua como operadora, tratando esses dados exclusivamente conforme as instruções do restaurante. Para os dados dos usuários do painel (dono e equipe), a plataforma é controladora.",
      },
      {
        title: "2. Dados tratados",
        text: "No cardápio do cliente, coletamos apenas o nome (e, quando informado, o telefone) para identificar o pedido na comanda. A localização GPS é solicitada apenas se o restaurante ativar a régua de segurança, é usada unicamente para confirmar que o pedido veio do local, e não é guardada com precisão — apenas o registro de que foi ou não verificada. No painel, tratamos e-mail, nome, função e registro de acesso da equipe do restaurante.",
      },
      {
        title: "3. Finalidades e base legal",
        text: "Os dados são usados para identificar e preparar o pedido, exibir o andamento da comanda, garantir a segurança antifraude, processar a assinatura e prestar o serviço contratado. A base legal é a execução do contrato e o legítimo interesse na operação do atendimento. Não usamos os dados do cliente final para publicidade própria.",
      },
      {
        title: "4. Compartilhamento e operadores",
        text: "Compartilhamos dados apenas com os operadores necessários à operação: o Supabase (hospedagem de dados e autenticação) e o Mercado Pago (processamento de pagamentos da assinatura), cada um sob suas próprias políticas de privacidade. Não vendemos nem cedemos dados a terceiros para fins de marketing.",
      },
      {
        title: "5. Segurança e retenção",
        text: "Os dados são protegidos por controle de acesso por função, isolamento por estabelecimento e transporte criptografado. As sessões das mesas expiram automaticamente após período de inatividade. Pedidos e registros de pagamento são mantidos enquanto exigido pela operação e pela obrigação fiscal; dados de clientes finais podem ser eliminados a pedido do restaurante que os coletou.",
      },
      {
        title: "6. Direitos do titular (LGPD)",
        text: "Nos termos da LGPD, o titular pode solicitar confirmação de tratamento, acesso, correção, portabilidade, anonimização ou eliminação dos seus dados, além de revogar o consentimento quando aplicável. Para dados de pedidos, a solicitação deve ser feita ao restaurante (controlador). Para dados da conta de painel, fale com a plataforma pelo canal de suporte informado no contrato.",
      },
      {
        title: "7. Cardápio de demonstração e cookies",
        text: "O cardápio de demonstração (casa-do-patio) usa conteúdo fixo de exemplo, não coleta nenhum dado pessoal e não envia pedidos a nenhum banco. A plataforma usa apenas o armazenamento local e a sessão do próprio navegador para manter o login e as preferências. Não usamos cookies de publicidade nem rastreamento de terceiros.",
      },
    ],
  },
};

function Legal({ path, go }: { path: "/termos" | "/privacidade"; go: Props["go"] }) {
  const content = legal[path];
  return (
    <div className="mx-auto px-5 py-16 md:px-8">
      <span className="eyebrow">INFORMAÇÕES IMPORTANTES</span>
      <h1 className="mt-3 font-['Manrope'] text-[38px] font-extrabold tracking-[-0.06em] text-[#20402e] sm:text-[50px]">
        {content.title}
      </h1>
      <p className="mt-3 text-[14px] leading-7 text-[#7d8d80]">{content.subtitle}</p>
      <div className="mt-8 rounded-xl border border-[#e4e9df] bg-[#eff5eb] p-4 text-[12px] leading-6 text-[#5d775f]">
        Texto informativo de demonstração. Estes termos não substituem documentos jurídicos
        revisados para uma operação comercial.
      </div>
      <div className="mt-10 space-y-5">
        {content.sections.map((section) => (
          <section key={section.title} className="rounded-2xl border border-[#e7ece4] bg-white p-6">
            <h2 className="text-[16px] font-bold text-[#2b4532]">{section.title}</h2>
            <p className="mt-3 text-[13px] leading-7 text-[#758577]">{section.text}</p>
          </section>
        ))}
      </div>
      <button onClick={() => go("/")} className="btn-secondary mt-8">
        Voltar ao início <ArrowRight size={15} />
      </button>
    </div>
  );
}

// ============================================================
// Fase 3: DeliveryPage — Página pública de delivery/retirada
// ============================================================
function DeliveryPage({ slug, go }: { slug: string; go: Props["go"] }) {
  const menu = usePublicMenu(slug);
  const restaurant = menu.restaurant;
  usePageMeta(deliveryPath(slug), restaurant?.name ?? null);
  const accent = restaurant?.theme_color || "#1e4433";
  const style = restaurant?.theme;

  // Fase 3 (item 6): o carrinho do cliente é PERSISTENTE (localStorage por
  // loja) — recarregar a página (ou abrir numa aba nova) não perde o que já
  // foi escolhido. Todos os hooks ficam ANTES dos returns condicionais.
  const [cart, setCart] = useState<DeliveryCartItem[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [deliverySettings, setDeliverySettings] = useState<any>(null);
  const [deliveryZones, setDeliveryZones] = useState<any[]>([]);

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

  const addToCart = (item: Omit<DeliveryCartItem, "id">) =>
    setCart((current) => addDeliveryItem(current, item));
  const changeQty = (id: string, delta: number) =>
    setCart((current) => changeDeliveryQuantity(current, id, delta));
  const removeLine = (id: string) => setCart((current) => removeDeliveryItem(current, id));
  const resetCart = () => {
    if (restaurant) clearDeliveryCart(restaurant.id);
    setCart([]);
  };

  if (menu.loading)
    return (
      <div className="mx-auto px-5 py-24 text-center text-[13px] text-[#8a968b]">
        Carregando delivery...
      </div>
    );
  if (!restaurant)
    return (
      <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
        <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#c8dabb]">404</span>
        <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">Delivery indisponível</h1>
        <p className="mt-3 text-[13px] leading-6 text-[#849287]">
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
        <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#c8dabb]">🚧</span>
        <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">Em construção</h1>
        <p className="mt-3 text-[13px] leading-6 text-[#849287]">
          Este delivery ainda não está publicado.
        </p>
      </div>
    );

  // Filtra produtos disponíveis e abertos agora
  const availableProducts = menu.products.filter(
    (product) => product.available && isOpenNow(product.windows),
  );
  const categories = [...new Set(availableProducts.map((p) => p.category))].filter(Boolean);

  return (
    <>
      <RestaurantHeader restaurant={restaurant} accent={accent} style={style} onMenu={() => {}} />
      <main id="conteudo" tabIndex={-1}>
        {!restaurant.published ? (
          <UnderConstruction restaurant={restaurant} go={go} />
        ) : (
          <>
            <section className="relative overflow-hidden" style={{ background: accent }}>
              <img
                src={restaurant.banner_url || photo}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full object-cover opacity-45"
              />
              <div
                className="absolute inset-0"
                style={{
                  background: `linear-gradient(to right, ${accent}f2, ${accent}a6, ${accent}59)`,
                }}
              />
              <div className="relative mx-auto flex min-h-[350px] flex-col justify-center px-5 py-12 md:px-8">
                {restaurant.logo_url && (
                  <img
                    src={restaurant.logo_url}
                    alt=""
                    aria-hidden="true"
                    className="mb-4 h-16 w-16 rounded-2xl bg-white object-contain p-1.5"
                  />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-bold tracking-[0.12em] text-white/85">
                    <Truck size={12} /> DELIVERY & RETIRADA
                  </span>
                  {restaurant.city && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/85">
                      <MapPin size={13} /> {restaurant.city}
                    </span>
                  )}
                </div>
                <h1 className="mt-5 max-w-[760px] font-['Manrope'] text-[40px] font-extrabold leading-[1.04] tracking-[-0.06em] text-white sm:text-[56px]">
                  {restaurant.name}
                </h1>
                <p className="mt-4 max-w-[540px] text-[14px] leading-7 text-white/75">
                  Peça para entregar ou retire no balcão. Cardápio completo, pagamento online ou na
                  entrega.
                </p>
                <button
                  onClick={() =>
                    document.getElementById("cardapio")?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="mt-8 rounded-xl bg-white px-6 py-4 text-[13px] font-extrabold transition-transform hover:-translate-y-0.5"
                  style={{ color: accent }}
                >
                  Ver cardápio <ArrowRight size={16} />
                </button>
              </div>
            </section>

            <section id="cardapio" className="mx-auto px-5 py-12 md:px-8">
              <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <span className="eyebrow" style={{ color: accent }}>
                    NOSSO CARDÁPIO
                  </span>
                  <h2 className="mt-2 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.055em] text-[#1f3b2a]">
                    Escolha seus pratos
                  </h2>
                </div>
              </div>

              {categories.length === 0 ? (
                <div className="empty-state flex flex-col items-center justify-center gap-3 py-16">
                  <UtensilsCrossed size={22} className="text-[#a9b5a8]" />
                  <p className="text-[13px] text-[#849287]">
                    Nenhum produto disponível no momento.
                  </p>
                </div>
              ) : (
                <>
                  <div className="mb-6 flex flex-wrap gap-2" role="tablist">
                    <button
                      role="tab"
                      aria-selected={true}
                      className={`rounded-full px-4 py-2 text-[11px] font-bold transition ${accent} text-white`}
                    >
                      Todos
                    </button>
                    {categories.map((category) => (
                      <button
                        key={category}
                        role="tab"
                        aria-selected={false}
                        className="rounded-full px-4 py-2 text-[11px] font-bold border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
                      >
                        {category}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-8">
                    {categories.map((category) => {
                      const productsInCategory = availableProducts.filter(
                        (p) => p.category === category,
                      );
                      return (
                        <section key={category} id={`cat-${category}`}>
                          <h3 className="mb-4 text-[18px] font-extrabold text-[#1f3b2a] flex items-center gap-2">
                            {category}
                            <span className="text-[11px] font-medium text-[#8a968b]">
                              ({productsInCategory.length})
                            </span>
                          </h3>
                          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {productsInCategory.map((product) => (
                              <ProductCard
                                key={product.id}
                                product={product}
                                extras={menu.extras}
                                accent={accent}
                                style={style ?? null}
                                onAdd={addToCart}
                              />
                            ))}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Seu pedido (Fase 3 item 6): o carrinho persistente do cliente */}
              <section id="pedido" className="mt-12">
                <div className="mb-6 flex items-end justify-between gap-4">
                  <div>
                    <span className="eyebrow" style={{ color: accent }}>
                      SEU PEDIDO
                    </span>
                    <h2 className="mt-2 font-['Manrope'] text-[30px] font-extrabold leading-tight tracking-[-0.055em] text-[#1f3b2a]">
                      Carrinho
                    </h2>
                  </div>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={resetCart}
                      className="text-[12px] font-bold text-[#849287] underline hover:text-[#5d6b60]"
                    >
                      Esvaziar carrinho
                    </button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <div className="empty-state flex flex-col items-center justify-center gap-3 py-12">
                    <ShoppingBag size={22} className="text-[#a9b5a8]" />
                    <p className="text-[13px] text-[#849287]">
                      Seu carrinho está vazio. Escolha os itens acima para continuar.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
                    <ul className="space-y-4">
                      {cart.map((item) => (
                        <li
                          key={item.id}
                          className="flex gap-4 border-b border-[#f0f2ec] pb-4 last:border-0"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-bold text-[#1f3b2a]">{item.name}</p>
                            {item.extras.length > 0 && (
                              <p className="mt-0.5 text-[12px] text-[#7b887e]">
                                {item.extras.join(", ")}
                              </p>
                            )}
                            {item.note && (
                              <p className="mt-0.5 text-[12px] italic text-[#9aa69c]">
                                “{item.note}”
                              </p>
                            )}
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Diminuir ${item.name}`}
                                onClick={() => changeQty(item.id, -1)}
                                className="h-7 w-7 rounded-lg border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
                              >
                                −
                              </button>
                              <span className="w-8 text-center text-[13px] font-bold">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Aumentar ${item.name}`}
                                onClick={() => changeQty(item.id, 1)}
                                className="h-7 w-7 rounded-lg border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() => removeLine(item.id)}
                                className="ml-2 text-[11px] font-bold text-[#bd6a4d] hover:underline"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                          <strong className="shrink-0 text-[14px] font-extrabold text-[#1f3b2a]">
                            {money((item.price + item.extrasPrice) * item.quantity)}
                          </strong>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 flex items-center justify-between border-t border-[#e4e9e0] pt-4 text-[15px] font-extrabold text-[#1f3b2a]">
                      <span>Subtotal</span>
                      <span>{money(deliveryCartTotal(cart))}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#849287]">
                      A taxa de entrega e o total final são calculados pelo restaurante no
                      pagamento.
                    </p>
                    <a
                      href="#checkout"
                      className="mt-4 flex items-center justify-center gap-2 rounded-xl py-3 text-[13px] font-extrabold transition-transform hover:-translate-y-0.5"
                      style={{ background: accent, color: "white" }}
                    >
                      Continuar com meus dados <ArrowRight size={15} />
                    </a>
                  </div>
                )}
              </section>

              {/* Endereço e pagamento */}
              <section id="checkout" className="mt-16">
                <h3 className="mb-6 text-[22px] font-extrabold text-[#1f3b2a]">
                  Endereço e pagamento
                </h3>
                <DeliveryAddressForm
                  restaurant={restaurant}
                  zones={deliveryZones}
                  settings={deliverySettings}
                  accent={accent}
                  cart={cart}
                  extras={menu.extras}
                  onOrderPlaced={resetCart}
                />
              </section>
            </section>
          </>
        )}
      </main>

      {/* Barra flutuante do carrinho (Fase 3 item 6): o cliente sempre vê o
          que já escolheu, mesmo estando longe do topo da página. */}
      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e6ebe4] bg-white/95 px-5 py-3 shadow-[0_-4px_18px_rgba(0,0,0,0.06)] backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
            <div>
              <p className="text-[12px] font-bold text-[#1f3b2a]">
                {deliveryCartCount(cart)} {deliveryCartCount(cart) === 1 ? "item" : "itens"} no
                carrinho
              </p>
              <p className="text-[11px] text-[#849287]">
                Subtotal {money(deliveryCartTotal(cart))}
              </p>
            </div>
            <a
              href="#pedido"
              className="rounded-xl px-5 py-2.5 text-[12px] font-extrabold"
              style={{ background: accent, color: "white" }}
            >
              Ver meu pedido
            </a>
          </div>
        </div>
      )}
    </>
  );
}

// Componente auxiliar para o card do produto (reutiliza lógica do RestaurantPage)
function ProductCard({
  product,
  extras,
  accent,
  style,
  onAdd,
}: {
  product: Product;
  extras: CatalogExtra[];
  accent: string;
  style: ThemeSettings | null;
  // Fase 3 (item 6): manda a linha para o carrinho persistente do cliente.
  onAdd?: (item: Omit<DeliveryCartItem, "id">) => void;
}) {
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const productExtras = extras.filter((extra) => extra.productIds.includes(product.id));

  const handleExtraToggle = (label: string) => {
    setSelectedExtras((prev) =>
      prev.includes(label) ? prev.filter((e) => e !== label) : [...prev, label],
    );
  };

  const handleAdd = () => {
    onAdd?.({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity: qty,
      note: note.trim(),
      extras: selectedExtras,
      extrasPrice: selectedExtras.reduce(
        (sum, label) => sum + (productExtras.find((extra) => extra.label === label)?.price ?? 0),
        0,
      ),
    });
    // Zera o formulário do card: a linha já está no carrinho.
    setQty(1);
    setNote("");
    setSelectedExtras([]);
  };

  return (
    <article className="flex flex-col rounded-2xl border border-[#e6ebe4] bg-white overflow-hidden transition-shadow hover:shadow-lg">
      {product.image && (
        <img src={product.image} alt="" aria-hidden="true" className="h-40 w-full object-cover" />
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-bold text-[#1f3b2a] line-clamp-1">{product.name}</h4>
          <Price
            price={product.price}
            compareAtPrice={product.compareAtPrice}
            className="shrink-0 font-extrabold"
            style={{ color: accent }}
          />
        </div>
        {product.description && (
          <p className="mt-1 text-[12px] text-[#849287] line-clamp-2">{product.description}</p>
        )}
        {productExtras.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {productExtras.map((extra) => (
              <label
                key={extra.label}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                  selectedExtras.includes(extra.label)
                    ? `${accent} text-white`
                    : "border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedExtras.includes(extra.label)}
                  onChange={() => handleExtraToggle(extra.label)}
                  className="h-4 w-4 accent-green-600"
                />
                <span>
                  {extra.label} +{money(extra.price)}
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="h-8 w-8 rounded-lg border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
            >
              −
            </button>
            <span className="w-10 text-center font-bold text-[13px]">{qty}</span>
            <button
              onClick={() => setQty((q) => Math.min(99, q + 1))}
              className="h-8 w-8 rounded-lg border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
            >
              +
            </button>
          </div>
          <button
            type="button"
            onClick={handleAdd}
            className="flex-1 rounded-xl py-3 text-[13px] font-extrabold transition-transform hover:-translate-y-0.5"
            style={{ background: accent, color: "white" }}
          >
            Adicionar
          </button>
        </div>
      </div>
    </article>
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
  const [mode, setMode] = useState<"delivery" | "takeout">(
    settings?.takeout_enabled ? "takeout" : "delivery",
  );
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

  // Retirada desativada no meio do pedido (config salva depois do load):
  // volta para entrega em vez de mandar um pedido que o servidor recusa.
  useEffect(() => {
    if (!settings) return;
    if (!settings.takeout_enabled && mode === "takeout") setMode("delivery");
  }, [settings, mode]);

  // Máscara simples de telefone: (11) 99999-9999
  const formatPhone = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 11);
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10)
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  };

  // Busca CEP via ViaCEP
  const fetchCep = async (cepValue: string) => {
    const clean = cepValue.replace(/\D/g, "");
    if (clean.length !== 8) return;
    try {
      const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      const data = await res.json();
      if (!data.erro) {
        setAddress(data.logradouro || "");
        setComplement(data.bairro || "");
      }
    } catch {}
  };

  useEffect(() => {
    if (cep.length === 9) fetchCep(cep);
  }, [cep]);

  // A2: o desconto é validado contra o subtotal do momento. Se o carrinho
  // muda, o cupom aplicado é descartado (o servidor revalida de qualquer
  // forma ao criar o pedido — isto é só a prévia do cliente).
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
              "Pagamento online indisponível no momento. Seu pedido foi registrado — fale com a loja.",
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
                <Mail size={14} /> E-mail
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
        <p className="mt-2 text-[11px] text-[#849287]">
          O e-mail é usado para a confirmação do pagamento online.
        </p>
      </div>

      <div className="rounded-2xl border border-[#e6ebe4] bg-white p-5">
        <h4 className="mb-4 text-[15px] font-bold text-[#1f3b2a]">Tipo de pedido</h4>
        <div className="flex gap-3">
          <label
            className={`flex-1 flex items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${mode === "delivery" ? `${accent} border-${accent} text-white` : "border-[#e3e9df] text-[#647469] hover:border-[#c5d3b8]"}`}
          >
            <input
              type="radio"
              name="mode"
              value="delivery"
              checked={mode === "delivery"}
              onChange={() => setMode("delivery")}
              className="sr-only"
            />
            <Truck size={20} />
            <span className="font-bold">Entrega</span>
          </label>
          {settings?.takeout_enabled && (
            <label
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${mode === "takeout" ? `${accent} border-${accent} text-white` : "border-[#e3e9df] text-[#647469] hover:border-[#c5d3b8]"}`}
            >
              <input
                type="radio"
                name="mode"
                value="takeout"
                checked={mode === "takeout"}
                onChange={() => setMode("takeout")}
                className="sr-only"
              />
              <Store size={20} />
              <span className="font-bold">Retirada</span>
            </label>
          )}
        </div>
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
                    {z.name} — Taxa: {money(z.fee_cents / 100)} | Mínimo:{" "}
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
            className={`flex-1 flex items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${paymentType === "online" ? `${accent} border-${accent} text-white` : "border-[#e3e9df] text-[#647469] hover:border-[#c5d3b8]"}`}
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
            className={`flex-1 flex items-center justify-center gap-2 rounded-xl border-2 p-4 transition ${paymentType === "cash" ? `${accent} border-${accent} text-white` : "border-[#e3e9df] text-[#647469] hover:border-[#c5d3b8]"}`}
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
        <p className="mt-2 text-[11px] text-[#849287]">
          O valor final é recalculado pelo restaurante com o cardápio do momento.
        </p>
      </div>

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
// Fase 3: DeliveryTrackPage — Acompanhamento do pedido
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
            <p className="mt-2 text-[13px] text-[#7f8f82]">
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
  // cegamente — o auto_return chega mesmo quando o webhook não processou.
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
            <button
              onClick={() => go("/")}
              className={`text-[12px] font-semibold hover:text-[#2c6c42] ${
                path === "/" ? "text-[#25543a]" : "text-[#758576]"
              }`}
            >
              Início
            </button>
            <button
              onClick={() => go(menuPath)}
              className={`text-[12px] font-semibold hover:text-[#2c6c42] ${
                path === menuPath ? "text-[#25543a]" : "text-[#758576]"
              }`}
            >
              Cardápio público
            </button>
            <button
              onClick={() => go("/planos")}
              className={`text-[12px] font-semibold hover:text-[#2c6c42] ${
                path === "/planos" ? "text-[#25543a]" : "text-[#758576]"
              }`}
            >
              Planos e preços
            </button>
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            <button
              onClick={() => go("/login")}
              className="px-3 py-2 text-[12px] font-bold text-[#3b5b42] hover:text-[#193b29]"
            >
              Entrar
            </button>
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
          <nav className="flex flex-col gap-1 border-t border-[#edf0e9] bg-white px-5 py-4 md:hidden">
            {[
              { label: "Início", url: "/" },
              { label: "Cardápio público", url: menuPath },
              { label: "Planos e preços", url: "/planos" },
              { label: "Entrar", url: "/login" },
              { label: "Criar conta", url: "/cadastro" },
            ].map((item) => (
              <button
                key={item.url}
                onClick={() => {
                  go(item.url);
                  setMobileMenu(false);
                }}
                className="rounded-lg px-3 py-3 text-left text-[13px] font-semibold text-[#42624b] hover:bg-[#eff5ec]"
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>
      <main>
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
                  <p className="mt-3 text-[12px] leading-6 text-[#7f9181]">{item.a}</p>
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
        ) : path === "/termos" || path === "/privacidade" ? (
          <Legal path={path} go={go} />
        ) : (
          <div className="mx-auto flex min-h-[65vh] flex-col items-center justify-center px-5 text-center">
            <span className="text-[72px] font-extrabold tracking-[-0.1em] text-[#c8dabb]">404</span>
            <h1 className="mt-2 text-[29px] font-bold text-[#24442f]">
              {path === "/404" || path.startsWith("/mesa/")
                ? "Essa mesa não foi encontrada."
                : "Essa página não foi encontrada."}
            </h1>
            <p className="mt-3 text-[13px] leading-6 text-[#849287]">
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
            <p className="mt-4 max-w-[290px] text-[12px] leading-6 text-white/50">
              Mais tempo para servir bem. Mais motivos para voltar. A tecnologia certa ao redor da
              mesa.
            </p>
          </div>
          <div>
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.14em] text-[#c8f179]">
              Explore
            </p>
            <div className="flex flex-col items-start gap-3">
              {[
                { label: "Página inicial", url: "/" },
                { label: "Cardápio público", url: menuPath },
                { label: "Planos e preços", url: "/planos" },
                { label: "Área do restaurante", url: "/login" },
              ].map((item) => (
                <button
                  key={item.url}
                  onClick={() => go(item.url)}
                  className="text-[12px] text-white/55 hover:text-white"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.14em] text-[#c8f179]">
              Informações
            </p>
            <div className="flex flex-col items-start gap-3">
              <button
                onClick={() => go("/termos")}
                className="text-[12px] text-white/55 hover:text-white"
              >
                Termos de Uso
              </button>
              <button
                onClick={() => go("/privacidade")}
                className="text-[12px] text-white/55 hover:text-white"
              >
                Política de Privacidade
              </button>
            </div>
          </div>
        </div>
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-6 text-[11px] text-white/35 md:px-8">
          <span>© {new Date().getFullYear()} QR Mesa Cardápio · Cardápio digital por QR Code</span>
          <span>Feito para bons encontros.</span>
        </div>
      </footer>
    </div>
  );
}
