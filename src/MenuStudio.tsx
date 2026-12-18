import { useState } from "react";
import {
  AlignLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  ExternalLink,
  Eye,
  LayoutGrid,
  MapPin,
  Package,
  Palette,
  Phone,
  Rocket,
  Share2,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { money, type Product, type Table } from "./data";
import type { Restaurant } from "./lib/auth";
import { copyText } from "./lib/clipboard";
import { isOpenNow } from "./lib/schedule";
import { setMenuPublished, updateRestaurantBrand } from "./lib/realdata";
import { menuUrl } from "./lib/routes";
import ImageField from "./ImageField";
import { DEFAULT_THEME, fontLinkHref, themeVars, type ThemeSettings } from "./lib/theme";

type Props = {
  restaurant: Restaurant;
  products: Product[];
  categories: string[];
  tables: Table[];
  canEdit: boolean;
  go: (path: string) => void;
  onSaved: () => void;
};

const PALETTE = [
  "#1e4433",
  "#204a34",
  "#7a1f2b",
  "#1d4ed8",
  "#7c2d12",
  "#5b21b6",
  "#0f766e",
  "#b45309",
];

const shareUrl = (slug: string) => menuUrl(slug);

function StepRow({
  icon: Icon,
  label,
  detail,
  done,
  recommended,
  action,
}: {
  icon: typeof Check;
  label: string;
  detail: string;
  done: boolean;
  recommended?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-[#f0f2ed] py-3 last:border-0">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          done ? "bg-[#e7f5e8] text-[#4c8a55]" : "bg-[#f3f4f1] text-[#a7b0a6]"
        }`}
      >
        {done ? <Check size={15} strokeWidth={3} /> : <Icon size={15} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-bold text-[#314236]">
          {label}
          {recommended && (
            <span className="ml-2 rounded-full bg-[#fff4e2] px-2 py-0.5 text-[10px] font-bold text-[#b37b26]">
              recomendado
            </span>
          )}
        </p>
        <p className="mt-0.5 text-[11px] text-[#9aa59a]">{detail}</p>
      </div>
      {action}
    </li>
  );
}

function TypographySection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  const fonts = [
    { value: null, label: "Padrão do sistema (DM Sans)" },
    { value: "inter", label: "Inter" },
    { value: "montserrat", label: "Montserrat" },
    { value: "poppins", label: "Poppins" },
    { value: "playfair", label: "Playfair Display" },
  ];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Tipografia</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-2">
        {fonts.map((font) => (
          <button
            key={font.value}
            type="button"
            onClick={() => setStyle((s) => ({ ...s, font: font.value as ThemeSettings["font"] }))}
            className={`w-full text-left rounded-lg border px-3 py-2 text-[11px] font-medium transition-colors ${
              style.font === font.value
                ? "border-[var(--accent)] bg-[var(--soft-bg)] text-[var(--accent)]"
                : "border-[var(--card-border)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            }`}
          >
            {font.label}
          </button>
        ))}
      </div>
    </details>
  );
}

function BackgroundSection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  const bgColors = ["#f8f8f5", "#f7f4ef", "#f2f6f8", "#f8f2f4", "#f4f7f0"];
  const patterns: { value: ThemeSettings["bg"]["pattern"]; label: string }[] = [
    { value: null, label: "Sem estampa" },
    { value: "listras", label: "Listras" },
    { value: "pontos", label: "Pontos" },
    { value: "malha", label: "Malha" },
    { value: "grade", label: "Grade" },
  ];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Fundo</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-4">
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Cor de fundo</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {bgColors.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setStyle((s) => ({ ...s, bg: { ...s.bg, color } }))}
                className={`h-8 w-8 rounded-lg border-2 transition-transform ${
                  style.bg.color.toLowerCase() === color.toLowerCase()
                    ? "scale-110 border-[var(--accent)]"
                    : "border-white shadow-[0_0_0_1px_#e2e7df]"
                }`}
                style={{ background: color }}
              />
            ))}
            <label className="flex items-center gap-2 rounded-lg border border-[#e5eae2] px-2 py-1.5 text-[11px] font-semibold text-[#7d8a7f]">
              Outra
              <input
                type="color"
                value={style.bg.color}
                onChange={(event) =>
                  setStyle((s) => ({ ...s, bg: { ...s.bg, color: event.target.value } }))
                }
                className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Estampa</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {patterns.map((pattern) => {
              const getPatternImage = (p: string) => {
                switch (p) {
                  case "listras":
                    return "repeating-linear-gradient(45deg, transparent 0 12px, rgba(0,0,0,.04) 12px 24px)";
                  case "pontos":
                    return "radial-gradient(circle, rgba(0,0,0,.05) 1.5px, transparent 1.5px)";
                  case "malha":
                    return "linear-gradient(rgba(0,0,0,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,.04) 1px, transparent 1px)";
                  case "grade":
                    return "linear-gradient(rgba(0,0,0,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,.08) 1px, transparent 1px)";
                  default:
                    return "none";
                }
              };
              const getPatternSize = (p: string | null) => {
                switch (p) {
                  case "pontos":
                    return "18px 18px";
                  case "malha":
                    return "22px 22px";
                  case "grade":
                    return "34px 34px";
                  default:
                    return "auto";
                }
              };
              return (
                <button
                  key={pattern.value}
                  type="button"
                  onClick={() =>
                    setStyle((s) => ({ ...s, bg: { ...s.bg, pattern: pattern.value } }))
                  }
                  className={`relative h-10 w-16 rounded-lg border-2 transition-transform ${
                    style.bg.pattern === pattern.value
                      ? "border-[var(--accent)]"
                      : "border-[var(--card-border)] hover:border-[var(--accent)]"
                  }`}
                  style={{
                    background: style.bg.color,
                    backgroundImage: pattern.value ? getPatternImage(pattern.value) : "none",
                    backgroundSize: getPatternSize(pattern.value),
                  }}
                >
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-medium text-[var(--text)]">
                    {pattern.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </details>
  );
}

function ButtonSection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  const buttonStyles = [
    { value: "pill" as const, label: "Pílula" },
    { value: "curved" as const, label: "Curvo" },
    { value: "square" as const, label: "Reto" },
  ];
  const buttonTextColors: { value: boolean; label: string; color: string }[] = [
    { value: true, label: "Automático", color: "" },
    { value: false, label: "Branco", color: "#ffffff" },
    { value: false, label: "Preto", color: "#000000" },
    { value: false, label: "Cinza escuro", color: "#16211c" },
  ];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Botões</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-4">
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Formato</p>
          <div className="mt-2 flex gap-3">
            {buttonStyles.map((btn) => (
              <button
                key={btn.value}
                type="button"
                onClick={() => setStyle((s) => ({ ...s, buttonStyle: btn.value }))}
                className={`relative h-12 w-20 rounded-lg border-2 flex items-center justify-center text-[10px] font-medium transition-colors ${
                  style.buttonStyle === btn.value
                    ? "border-[var(--accent)]"
                    : "border-[var(--card-border)] hover:border-[var(--accent)]"
                }`}
              >
                <span
                  className={`px-3 py-1.5 rounded-[inherit] text-white font-bold ${
                    btn.value === "pill"
                      ? "rounded-full"
                      : btn.value === "curved"
                        ? "rounded-lg"
                        : "rounded-md"
                  }`}
                  style={{
                    background: accent,
                    borderRadius:
                      btn.value === "pill" ? "999px" : btn.value === "curved" ? "11px" : "4px",
                  }}
                >
                  {btn.label}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Cor do texto do botão</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {buttonTextColors.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() =>
                  setStyle((s) => ({
                    ...s,
                    buttonText: { auto: opt.value, color: opt.value ? "" : opt.color },
                  }))
                }
                className={`h-8 w-8 rounded-lg border-2 transition-transform ${
                  style.buttonText.auto === opt.value && style.buttonText.color === opt.color
                    ? "border-[var(--accent)]"
                    : "border-white shadow-[0_0_0_1px_#e2e7df]"
                }`}
                style={{ background: opt.color || accent }}
              />
            ))}
          </div>
        </div>
      </div>
    </details>
  );
}

function CardSection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  const cardStyles = [
    { value: "borderless" as const, label: "Sem borda" },
    { value: "elevated" as const, label: "Elevado" },
    { value: "outlined" as const, label: "Com borda" },
  ];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Cards</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 flex gap-3">
        {cardStyles.map((card) => (
          <button
            key={card.value}
            type="button"
            onClick={() => setStyle((s) => ({ ...s, card: card.value }))}
            className={`relative h-20 w-28 rounded-lg border-2 flex flex-col items-center justify-center gap-2 p-2 transition-colors ${
              style.card === card.value
                ? "border-[var(--accent)]"
                : "border-[var(--card-border)] hover:border-[var(--accent)]"
            }`}
          >
            <div
              className={`w-full h-12 rounded border flex items-center justify-center ${
                card.value === "borderless"
                  ? "border-transparent bg-[var(--surface)]"
                  : card.value === "elevated"
                    ? "border-transparent bg-white shadow-lg"
                    : "border-[var(--card-border)] bg-white"
              }`}
            />
            <span className="text-[10px] font-medium text-[var(--text)]">{card.label}</span>
          </button>
        ))}
      </div>
    </details>
  );
}

function TextSection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  const textColors: { value: boolean; label: string; color: string }[] = [
    { value: true, label: "Automático", color: "" },
    { value: false, label: "Branco", color: "#ffffff" },
    { value: false, label: "Preto", color: "#000000" },
    { value: false, label: "Cinza escuro", color: "#16211c" },
  ];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Cor do texto</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {textColors.map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() =>
              setStyle((s) => ({
                ...s,
                text: { auto: opt.value, color: opt.value ? "" : opt.color },
              }))
            }
            className={`h-8 w-8 rounded-lg border-2 transition-transform ${
              style.text.auto === opt.value && style.text.color === opt.color
                ? "border-[var(--accent)]"
                : "border-white shadow-[0_0_0_1px_#e2e7df]"
            }`}
            style={{ background: opt.color || style.bg.color }}
          />
        ))}
      </div>
    </details>
  );
}

export default function MenuStudio({
  restaurant,
  products,
  categories,
  tables,
  canEdit,
  go,
  onSaved,
}: Props) {
  const [logo, setLogo] = useState(restaurant.logo_url);
  const [banner, setBanner] = useState(restaurant.banner_url);
  const [accent, setAccent] = useState(restaurant.theme_color || "#1e4433");
  const [style, setStyle] = useState<ThemeSettings>(restaurant.theme ?? DEFAULT_THEME);
  const [description, setDescription] = useState(restaurant.description);
  const [hours, setHours] = useState(restaurant.hours);
  const [address, setAddress] = useState(restaurant.address);
  const [phone, setPhone] = useState(restaurant.phone);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);

  const url = shareUrl(restaurant.slug);
  const styleChanged = JSON.stringify(style) !== JSON.stringify(restaurant.theme ?? DEFAULT_THEME);
  const dirty =
    logo !== restaurant.logo_url ||
    banner !== restaurant.banner_url ||
    accent !== (restaurant.theme_color || "#1e4433") ||
    styleChanged;
  // S4 (D12): o preview é "exatamente o que o cliente vê" — mesmo filtro das
  // outras telas, incluindo a janela de venda.
  const available = products.filter((product) => product.available && isOpenNow(product.windows));
  const previewCategories = ["Todos", ...new Set(available.map((p) => p.category))];
  const requiredDone = categories.length > 0 && products.length > 0 && tables.length > 0;

  const flash = (tone: "ok" | "error", text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const saveBrand = async () => {
    setBusy("brand");
    const error = await updateRestaurantBrand({
      restaurantId: restaurant.id,
      logoUrl: logo,
      bannerUrl: banner,
      themeColor: accent,
      theme: style,
    });
    setBusy("");
    if (error) return flash("error", `Não foi possível salvar: ${error}`);
    onSaved();
    flash("ok", "Aparência do cardápio salva.");
  };

  const profileDirty =
    description !== restaurant.description ||
    hours !== restaurant.hours ||
    address !== restaurant.address ||
    phone !== restaurant.phone;

  const saveProfile = async () => {
    setBusy("profile");
    const error = await updateRestaurantBrand({
      restaurantId: restaurant.id,
      description: description.trim(),
      hours: hours.trim(),
      address: address.trim(),
      phone: phone.trim(),
    });
    setBusy("");
    if (error) return flash("error", `Não foi possível salvar: ${error}`);
    onSaved();
    flash("ok", "Sobre o restaurante salvo. Já aparece na página pública.");
  };

  const togglePublish = async () => {
    setBusy("publish");
    const error = await setMenuPublished(restaurant.id, !restaurant.published);
    setBusy("");
    if (error) return flash("error", `Não foi possível publicar: ${error}`);
    onSaved();
    flash(
      "ok",
      restaurant.published
        ? "Cardápio saiu do ar (rascunho)."
        : "Cardápio publicado! Já está no endereço público.",
    );
  };

  const doCopy = async () => {
    const ok = await copyText(url);
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 2500);
  };

  const shareNative = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: restaurant.name, text: "Cardápio", url });
        return;
      } catch {
        /* usuário cancelou */
      }
    }
    doCopy();
  };

  type Step = {
    icon: typeof Store;
    label: string;
    detail: string;
    done: boolean;
    recommended?: boolean;
    inline?: boolean;
    link?: { label: string; path: string };
  };

  const steps: Step[] = [
    {
      icon: Store,
      label: "Dados do restaurante",
      detail: "Nome, endereço do cardápio e cidade",
      done: true,
      link: { label: "Ajustar", path: "/app/config" },
    },
    {
      icon: Palette,
      label: "Logo, banner e cor",
      detail:
        logo && banner ? "Identidade visual pronta" : "Envie o logo e o banner do restaurante",
      done: Boolean(logo && banner),
      recommended: true,
      inline: true,
    },
    {
      icon: LayoutGrid,
      label: "Pelo menos 1 categoria",
      detail: `${categories.length} cadastrada(s)`,
      done: categories.length > 0,
      link: { label: categories.length ? "Gerenciar" : "Criar categoria", path: "/app/manager" },
    },
    {
      icon: Package,
      label: "Pelo menos 1 produto",
      detail: `${products.length} no cardápio`,
      done: products.length > 0,
      link: { label: products.length ? "Gerenciar" : "Criar produto", path: "/app/manager" },
    },
    {
      icon: UtensilsCrossed,
      label: "Pelo menos 1 mesa com QR Code",
      detail: `${tables.length} cadastrada(s)`,
      done: tables.length > 0,
      link: { label: tables.length ? "Gerenciar" : "Cadastrar mesa", path: "/app/cashier" },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">EXPERIÊNCIA / PUBLICAÇÃO</p>
          <h1 className="page-title mt-2">Meu cardápio</h1>
          <p className="mt-2 text-[13px] text-[#8c968e]">
            Passo a passo do rascunho ao cardápio no ar: identidade, catápio, mesas e publicação.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[11px] font-bold ${
            restaurant.published ? "bg-[#e7f5e8] text-[#39844f]" : "bg-[#fff4e2] text-[#b37b26]"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${restaurant.published ? "bg-[#54b06a]" : "bg-[#e0a13c]"}`}
          />
          {restaurant.published ? "Cardápio publicado" : "Rascunho — público não vê"}
        </span>
      </div>

      {notice && (
        <p
          role="status"
          className={`rounded-xl px-4 py-3 text-[12px] font-semibold ${
            notice.tone === "ok" ? "bg-[#edf7e9] text-[#3e774a]" : "bg-[#fff1ed] text-[#ba604d]"
          }`}
        >
          {notice.text}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="section-title">Seu endereço público</h2>
              <p className="mt-1 text-[12px] text-[#9aa59a]">
                É este link que o cliente abre — e o que você compartilha.
              </p>
            </div>
            <button
              onClick={() => window.open(url, "_blank", "noopener")}
              className="btn-secondary min-h-[38px] text-[11px]"
            >
              <ExternalLink size={14} /> Ver como cliente
            </button>
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#e5ebe2] bg-[#f8faf6] p-3">
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#3d5744]">
              {url}
            </span>
            <button onClick={doCopy} className="btn-primary min-h-[38px] shrink-0 text-[11px]">
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copiado!" : "Copiar"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${restaurant.name} — cardápio: ${url}`)}`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary min-h-[38px] text-[11px]"
            >
              Compartilhar no WhatsApp
            </a>
            <button onClick={shareNative} className="btn-secondary min-h-[38px] text-[11px]">
              <Share2 size={14} /> Mais opções
            </button>
          </div>

          <div className="mt-6 rounded-xl border border-[#eef1ec] bg-[#fbfcfa] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-bold text-[#314236]">
                  {restaurant.published ? "Cardápio no ar" : "Cardápio em rascunho"}
                </p>
                <p className="mt-1 text-[11px] leading-5 text-[#8d9a8e]">
                  {restaurant.published
                    ? "Qualquer pessoa com o link (ou o QR da mesa) vê o cardápio."
                    : "Enquanto não publicar, o público vê a tela “em construção”."}
                </p>
              </div>
              <button
                onClick={togglePublish}
                disabled={!canEdit || Boolean(busy) || (!restaurant.published && !requiredDone)}
                title={
                  !restaurant.published && !requiredDone
                    ? "Cadastre ao menos 1 categoria, 1 produto e 1 mesa antes de publicar"
                    : undefined
                }
                className={restaurant.published ? "btn-secondary" : "btn-primary"}
              >
                {busy === "publish"
                  ? "Salvando..."
                  : restaurant.published
                    ? "Voltar para rascunho"
                    : "Publicar cardápio"}
                {!restaurant.published && <Rocket size={15} />}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
          <h2 className="section-title">Passo a passo</h2>
          <p className="mt-1 text-[12px] text-[#9aa59a]">
            Complete os itens e publique quando estiver tudo pronto.
          </p>
          <ul className="mt-4">
            {steps.map((step) => (
              <StepRow
                key={step.label}
                icon={step.icon}
                label={step.label}
                detail={step.detail}
                done={step.done}
                recommended={step.recommended}
                action={
                  step.link ? (
                    <button
                      onClick={() => go(step.link!.path)}
                      className="flex items-center gap-1 rounded-lg border border-[#e4eae1] px-3 py-1.5 text-[11px] font-bold text-[#4c7352] hover:bg-[#f3f8f0]"
                    >
                      {step.link.label} <ArrowRight size={13} />
                    </button>
                  ) : step.inline && !step.done && canEdit ? (
                    <span className="text-[11px] font-semibold text-[#b37b26]">falta upload</span>
                  ) : undefined
                }
              />
            ))}
          </ul>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="section-title">Aparência do cardápio</h2>
            <p className="mt-1 text-[12px] text-[var(--muted)]">
              Logo, banner, fonte, fundo, botões, cards e cor do texto — veja antes de publicar.
            </p>
          </div>
          <button
            onClick={() => setPreview((open) => !open)}
            className="btn-secondary min-h-[38px] text-[11px]"
          >
            <Eye size={14} /> {preview ? "Esconder prévia" : "Pré-visualizar"}
          </button>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="space-y-5">
            <ImageField
              value={logo}
              onChange={setLogo}
              restaurantId={restaurant.id}
              kind="logo"
              label="Logo do restaurante"
              previewClass="h-24 w-36"
              hint="Aparece no topo do cardápio e no QR das mesas."
            />
            <ImageField
              value={banner}
              onChange={setBanner}
              restaurantId={restaurant.id}
              kind="banner"
              label="Banner do cardápio"
              previewClass="h-32 w-full"
              hint="Imagem de fundo do topo do cardápio. Recomendado 1200x400."
            />
            <div>
              <p className="text-[12px] font-semibold">Cor do cardápio</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Cor ${color}`}
                    onClick={() => setAccent(color)}
                    className={`h-8 w-8 rounded-lg border-2 transition-transform ${
                      accent.toLowerCase() === color.toLowerCase()
                        ? "scale-110 border-[#26432f]"
                        : "border-white shadow-[0_0_0_1px_#e2e7df]"
                    }`}
                    style={{ background: color }}
                  />
                ))}
                <label className="flex items-center gap-2 rounded-lg border border-[#e5eae2] px-2 py-1.5 text-[11px] font-semibold text-[#7d8a7f]">
                  Outra
                  <input
                    type="color"
                    value={accent}
                    onChange={(event) => setAccent(event.target.value)}
                    className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>
            </div>

            {/* 5 sub-seções do tema */}
            <div className="space-y-4 border-t border-[#eef1ec] pt-4">
              <TypographySection style={style} setStyle={setStyle} accent={accent} />
              <BackgroundSection style={style} setStyle={setStyle} accent={accent} />
              <ButtonSection style={style} setStyle={setStyle} accent={accent} />
              <CardSection style={style} setStyle={setStyle} accent={accent} />
              <TextSection style={style} setStyle={setStyle} accent={accent} />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={saveBrand}
                disabled={!canEdit || Boolean(busy) || !dirty}
                className="btn-primary"
              >
                {busy === "brand" ? "Salvando..." : "Salvar aparência"}
              </button>
              {dirty && (
                <span className="text-[11px] font-semibold text-[#b37b26]">
                  Alterações não salvas
                </span>
              )}
            </div>
          </div>

          {preview ? (
            <div
              className="menu overflow-hidden rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)]"
              style={themeVars(style, accent)}
            >
              {fontLinkHref(style) && (
                <link rel="stylesheet" href={fontLinkHref(style) as string} />
              )}
              <div className="flex items-center justify-between border-b border-[var(--card-border)] bg-[var(--surface)] px-4 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Pré-visualização
                </span>
                <span className="text-[10px] font-semibold text-[var(--muted)]">
                  /{restaurant.slug}
                </span>
              </div>
              <div
                className="relative h-[150px] overflow-hidden"
                style={{ background: style.bg.color }}
              >
                <img
                  src={banner || "/images/restaurant.webp"}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover opacity-45"
                />
                {style.bg.pattern && (
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundImage: `var(--menu-pattern)`,
                      backgroundSize: `var(--menu-pattern-size, auto)`,
                    }}
                  />
                )}
                <div className="relative flex h-full flex-col justify-center gap-2 px-5 text-white">
                  <div className="flex items-center gap-2">
                    {logo && (
                      <img
                        src={logo}
                        alt=""
                        className="h-8 w-8 rounded-md bg-white object-contain"
                      />
                    )}
                    <span className="text-[15px] font-extrabold tracking-tight">
                      {restaurant.name}
                    </span>
                  </div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] opacity-90">
                    Cardápio digital
                  </p>
                </div>
              </div>
              <div className="p-4">
                <div className="mb-3 flex gap-1.5 overflow-hidden">
                  {previewCategories.slice(0, 4).map((item, index) => (
                    <span
                      key={item}
                      className="whitespace-nowrap rounded-full px-3 py-1.5 text-[10px] font-bold"
                      style={
                        index === 0
                          ? { background: accent, color: "#fff" }
                          : { border: "1px solid var(--card-border)", color: "var(--muted)" }
                      }
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <div className="space-y-2">
                  {available.slice(0, 3).map((product) => (
                    <div
                      key={product.id}
                      className="flex items-center gap-3 rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] p-2"
                    >
                      <img
                        src={product.image}
                        alt=""
                        className="h-10 w-10 rounded-md bg-[var(--surface)] object-cover"
                      />
                      <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[var(--text)]">
                        {product.name}
                      </span>
                      <span className="text-[11px] font-extrabold text-[var(--price)]">
                        {money(product.price)}
                      </span>
                    </div>
                  ))}
                  {available.length === 0 && (
                    <p className="rounded-lg bg-[var(--surface)] px-3 py-4 text-center text-[11px] text-[var(--muted)]">
                      Cadastre produtos para ver aqui.
                    </p>
                  )}
                </div>
                <div
                  className="mt-4 rounded-lg px-4 py-3 text-center text-[11px] font-bold text-white"
                  style={{ background: accent }}
                >
                  Escaneie o QR da sua mesa e peça
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-state flex flex-col items-center justify-center gap-3">
              <Eye size={22} className="text-[#a9b5a8]" />
              <p>
                Clique em <strong>Pré-visualizar</strong> para ver exatamente como o cliente enxerga
                o cardápio — antes de publicar.
              </p>
              <button onClick={() => setPreview(true)} className="btn-secondary text-[11px]">
                Abrir pré-visualização
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="section-title">Sobre o restaurante</h2>
            <p className="mt-1 max-w-[560px] text-[12px] leading-5 text-[#9aa59a]">
              Aparece na seção "Sobre" da página pública{" "}
              <span className="break-all font-mono">{url}</span>, antes do cardápio. Deixe em branco
              o que não quiser exibir.
            </p>
          </div>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary min-h-[38px] text-[11px]"
          >
            <ExternalLink size={14} /> Ver página
          </a>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <label className="block text-[12px] font-bold text-[#354e3b] md:col-span-2">
            <span className="flex items-center gap-2">
              <AlignLeft size={14} /> Sobre
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={600}
              rows={4}
              placeholder="Conte a história do restaurante: o que vocês servem, o que torna o lugar especial e para quem é."
              className="input-field mt-2 w-full resize-none"
            />
            <span className="mt-1 block text-right text-[10px] font-normal text-[#a4ada4]">
              {description.length}/600
            </span>
          </label>
          <label className="block text-[12px] font-bold text-[#354e3b]">
            <span className="flex items-center gap-2">
              <Clock3 size={14} /> Horário de funcionamento
            </span>
            <input
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              maxLength={120}
              placeholder="Ex: Seg a Sex, 18h às 23h · Sáb e Dom, 12h às 23h"
              className="input-field mt-2 w-full"
            />
          </label>
          <label className="block text-[12px] font-bold text-[#354e3b]">
            <span className="flex items-center gap-2">
              <MapPin size={14} /> Endereço
            </span>
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              maxLength={160}
              placeholder="Ex: Rua das Flores, 120 — Centro"
              className="input-field mt-2 w-full"
            />
          </label>
          <label className="block text-[12px] font-bold text-[#354e3b]">
            <span className="flex items-center gap-2">
              <Phone size={14} /> Telefone / WhatsApp
            </span>
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              maxLength={40}
              placeholder="Ex: (11) 99999-0000"
              className="input-field mt-2 w-full"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            onClick={saveProfile}
            disabled={!canEdit || Boolean(busy) || !profileDirty}
            className="btn-primary"
          >
            {busy === "profile" ? "Salvando..." : "Salvar sobre o restaurante"}
          </button>
          {profileDirty && (
            <span className="text-[11px] font-semibold text-[#b37b26]">Alterações não salvas</span>
          )}
        </div>
      </div>
    </div>
  );
}
