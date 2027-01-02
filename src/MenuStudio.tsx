import { useState } from "react";
import {
  AlignLeft,
  ArrowRight,
  AtSign,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  LayoutGrid,
  Loader2,
  MapPin,
  Music2,
  Package,
  Palette,
  Phone,
  Play,
  Rocket,
  Search,
  Share2,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { money, type Product, type Table } from "./data";
import SocialMediaManager from "./SocialMediaManager";
import type { Restaurant } from "./lib/auth";
import { copyText } from "./lib/clipboard";
import {
  cleanCep,
  DEFAULT_SCHEDULE,
  formatAddress,
  formatCep,
  formatCity,
  formatHoursText,
  lookupCep,
  normalizeSocialLinks,
  normalizeSocialUrl,
  parseAddress,
  parseHoursText,
  SOCIAL_NETWORKS,
  WEEK_DAYS,
  type DayKey,
  type DaySchedule,
  type SocialLinks,
  type SocialNetwork,
  type WeeklySchedule,
} from "./lib/profile";
import { isOpenNow } from "./lib/schedule";
import { setMenuPublished, updateRestaurantBrand } from "./lib/realdata";
import { menuUrl } from "./lib/routes";
import ImageField from "./ImageField";
import {
  contrastInk,
  DEFAULT_THEME,
  fontLinkHref,
  luminance,
  mix,
  patternStyle,
  themeVars,
  type BgPattern,
  type ThemeSettings,
} from "./lib/theme";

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

const SOCIAL_ICONS: Record<SocialNetwork, typeof AtSign> = {
  instagram: AtSign,
  facebook: Globe,
  tiktok: Music2,
  youtube: Play,
};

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

// Swatch de cor com estado de seleção visível (borda de destaque + visto).
// O visto usa a tinta de contraste da própria cor do swatch - dá para saber
// a opção marcada mesmo com paletas parecidas.
function ColorSwatch({
  color,
  selected,
  onSelect,
  label,
  children,
}: {
  color: string;
  selected: boolean;
  onSelect: () => void;
  label: string;
  children?: React.ReactNode;
}) {
  const ink = contrastInk(color);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onSelect}
      className={`relative flex h-8 w-8 items-center justify-center rounded-lg border-2 text-[10px] font-extrabold transition-transform ${
        selected
          ? "scale-110 border-[var(--accent)]"
          : "border-white shadow-[0_0_0_1px_#e2e7df] hover:scale-105"
      }`}
      style={{ background: color, color: ink }}
    >
      {children}
      {selected && (
        <span
          className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full"
          style={{ background: "var(--accent)" }}
        >
          <Check size={9} strokeWidth={4} className="text-white" />
        </span>
      )}
    </button>
  );
}

// Campo "Outra" - paleta fixa nunca cobre todos os gostos; o color input resolve.
function CustomColorField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
}) {
  return (
    <label
      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e5eae2] px-2 py-1.5 text-[11px] font-semibold text-[#7d8a7f]"
      title={label}
    >
      Outra
      <input
        type="color"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
      />
    </label>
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
  const bgColors = ["#f8f8f5", "#f7f4ef", "#f2f6f8", "#f8f2f4", "#f4f7f0", "#101c17"];
  const patterns: { value: BgPattern | null; label: string }[] = [
    { value: null, label: "Sem estampa" },
    { value: "listras", label: "Listras" },
    { value: "pontos", label: "Pontos" },
    { value: "malha", label: "Malha" },
    { value: "grade", label: "Grade" },
    { value: "ondas", label: "Ondas" },
    { value: "xadrez", label: "Xadrez" },
  ];
  // A estampa do swatch é a MESMA do tema aplicado (patternStyle), senão a
  // prévia do seletor mente sobre o resultado final.
  const labelInk = contrastInk(style.bg.color);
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
              <ColorSwatch
                key={color}
                color={color}
                label={`Cor de fundo ${color}`}
                selected={style.bg.color.toLowerCase() === color.toLowerCase()}
                onSelect={() => setStyle((s) => ({ ...s, bg: { ...s.bg, color } }))}
              />
            ))}
            <CustomColorField
              value={style.bg.color}
              label="Cor de fundo personalizada"
              onChange={(color) => setStyle((s) => ({ ...s, bg: { ...s.bg, color } }))}
            />
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Estampa</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {patterns.map((pattern) => {
              const css = pattern.value ? patternStyle(pattern.value, style.bg.color) : null;
              const selected = style.bg.pattern === pattern.value;
              return (
                <button
                  key={pattern.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    setStyle((s) => ({ ...s, bg: { ...s.bg, pattern: pattern.value } }))
                  }
                  className={`relative h-11 w-[74px] overflow-hidden rounded-lg border-2 transition-transform ${
                    selected
                      ? "scale-105 border-[var(--accent)]"
                      : "border-[#e2e7df] hover:scale-105 hover:border-[var(--accent)]"
                  }`}
                  style={{
                    background: style.bg.color,
                    backgroundImage: css ? css.image : "none",
                    backgroundSize: css ? css.size : "auto",
                    backgroundPosition: css ? css.position : "0 0",
                  }}
                >
                  <span
                    className="absolute inset-x-1 bottom-1 rounded-md px-1 py-0.5 text-center text-[9px] font-bold leading-tight"
                    style={{
                      color: labelInk,
                      background:
                        luminance(style.bg.color) > 0.45
                          ? "rgba(255,255,255,0.72)"
                          : "rgba(0,0,0,0.45)",
                    }}
                  >
                    {pattern.label}
                  </span>
                  {selected && (
                    <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)]">
                      <Check size={10} strokeWidth={4} className="text-white" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] leading-4 text-[#a0aaa0]">
            A estampa acompanha a cor do fundo - em temas escuros a tinta vira clara.
          </p>
        </div>
      </div>
    </details>
  );
}

// Cor do cabeçalho (barra fixa do topo da página pública). O padrão deriva do
// fundo para garantir diferença entre fundo e header; o dono pode cravar uma cor.
function HeaderSection({
  style,
  setStyle,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
}) {
  const autoColor =
    luminance(style.bg.color) < 0.45 ? mix(style.bg.color, 0.16, "#ffffff") : "#ffffff";
  const headerColors = ["#ffffff", "#f7f4ef", "#f2f6f8", autoColor, "#16211c"];
  const autoSelected = style.header.auto;
  const fixedSelected = !autoSelected;
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Cabeçalho</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-2">
        <p className="text-[11px] font-medium text-[var(--muted)]">Cor do cabeçalho</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={autoSelected}
            onClick={() => setStyle((s) => ({ ...s, header: { auto: true, color: "" } }))}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg border-2 px-2.5 text-[10px] font-bold transition-transform ${
              autoSelected
                ? "scale-105 border-[var(--accent)] text-[var(--accent)]"
                : "border-[#e2e7df] text-[#7d8a7f] hover:border-[var(--accent)]"
            }`}
          >
            <span
              className="h-3.5 w-3.5 rounded border border-[#dfe5dc]"
              style={{ background: autoColor }}
            />
            Automático
            {autoSelected && <Check size={11} strokeWidth={4} />}
          </button>
          {headerColors.map((color) => (
            <ColorSwatch
              key={color}
              color={color}
              label={`Cor do cabeçalho ${color}`}
              selected={fixedSelected && style.header.color.toLowerCase() === color.toLowerCase()}
              onSelect={() => setStyle((s) => ({ ...s, header: { auto: false, color } }))}
            />
          ))}
          <CustomColorField
            value={fixedSelected ? style.header.color : "#ffffff"}
            label="Cor do cabeçalho personalizada"
            onChange={(color) => setStyle((s) => ({ ...s, header: { auto: false, color } }))}
          />
        </div>
        <p className="text-[10px] leading-4 text-[#a0aaa0]">
          No automático o cabeçalho sempre contrasta com o fundo da página. Escolha uma cor fixa
          para dar destaque a ele.
        </p>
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
  const buttonTextColors: { label: string; color: string }[] = [
    { label: "Branco", color: "#ffffff" },
    { label: "Preto", color: "#000000" },
    { label: "Cinza escuro", color: "#16211c" },
  ];
  const autoBtnSelected = style.buttonText.auto;
  // Cor efetiva do botão: `auto` herda a "Cor do cardápio"; a fixa vence.
  // As prévias abaixo (formato e tinta do texto) mostram essa cor.
  const buttonBg = !style.button.auto && style.button.color ? style.button.color : accent;
  const autoButtonSelected = style.button.auto;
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
          <p className="text-[11px] font-medium text-[var(--muted)]">Cor do botão</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={autoButtonSelected}
              onClick={() => setStyle((s) => ({ ...s, button: { auto: true, color: "" } }))}
              className={`relative flex h-8 items-center gap-1.5 rounded-lg border-2 px-2.5 text-[10px] font-bold transition-transform ${
                autoButtonSelected
                  ? "scale-105 border-[var(--accent)] text-[var(--accent)]"
                  : "border-[#e2e7df] text-[#7d8a7f] hover:border-[var(--accent)]"
              }`}
            >
              <span
                className="flex h-4 items-center justify-center rounded px-1.5 text-[9px] font-extrabold"
                style={{ background: accent, color: contrastInk(accent) }}
              >
                Aa
              </span>
              Automático
              {autoButtonSelected && <Check size={11} strokeWidth={4} />}
            </button>
            {PALETTE.map((color) => (
              <ColorSwatch
                key={color}
                color={color}
                label={`Cor do botão ${color}`}
                selected={
                  !autoButtonSelected && style.button.color.toLowerCase() === color.toLowerCase()
                }
                onSelect={() => setStyle((s) => ({ ...s, button: { auto: false, color } }))}
              />
            ))}
            <CustomColorField
              value={!autoButtonSelected && style.button.color ? style.button.color : accent}
              label="Cor do botão personalizada"
              onChange={(color) => setStyle((s) => ({ ...s, button: { auto: false, color } }))}
            />
          </div>
          <p className="mt-2 text-[10px] leading-4 text-[#a0aaa0]">
            No automático o botão herda a "Cor do cardápio". Escolha uma cor fixa para separar os
            dois.
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Formato</p>
          <div className="mt-2 flex gap-3">
            {buttonStyles.map((btn) => {
              const selected = style.buttonStyle === btn.value;
              return (
                <button
                  key={btn.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setStyle((s) => ({ ...s, buttonStyle: btn.value }))}
                  className={`relative h-12 w-20 rounded-lg border-2 flex items-center justify-center transition-colors ${
                    selected
                      ? "border-[var(--accent)]"
                      : "border-[#e2e7df] hover:border-[var(--accent)]"
                  }`}
                >
                  <span
                    className="px-3 py-1.5 text-[10px] font-bold"
                    style={{
                      background: buttonBg,
                      color: contrastInk(buttonBg),
                      borderRadius:
                        btn.value === "pill" ? "999px" : btn.value === "curved" ? "11px" : "4px",
                    }}
                  >
                    {btn.label}
                  </span>
                  {selected && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)]">
                      <Check size={10} strokeWidth={4} className="text-white" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">Cor do texto do botão</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={autoBtnSelected}
              onClick={() => setStyle((s) => ({ ...s, buttonText: { auto: true, color: "" } }))}
              className={`relative flex h-8 items-center gap-1.5 rounded-lg border-2 px-2.5 text-[10px] font-bold transition-transform ${
                autoBtnSelected
                  ? "scale-105 border-[var(--accent)] text-[var(--accent)]"
                  : "border-[#e2e7df] text-[#7d8a7f] hover:border-[var(--accent)]"
              }`}
            >
              <span
                className="flex h-4 w-4 items-center justify-center rounded text-[9px] font-extrabold"
                style={{ background: buttonBg, color: contrastInk(buttonBg) }}
              >
                Aa
              </span>
              Automático
              {autoBtnSelected && <Check size={11} strokeWidth={4} />}
            </button>
            {buttonTextColors.map((opt) => (
              <ColorSwatch
                key={opt.label}
                color={opt.color}
                label={`Texto do botão ${opt.label}`}
                selected={
                  !autoBtnSelected &&
                  style.buttonText.color.toLowerCase() === opt.color.toLowerCase()
                }
                onSelect={() =>
                  setStyle((s) => ({ ...s, buttonText: { auto: false, color: opt.color } }))
                }
              >
                <span className="text-[11px] font-extrabold">Aa</span>
              </ColorSwatch>
            ))}
            <CustomColorField
              value={
                !autoBtnSelected && style.buttonText.color ? style.buttonText.color : "#ffffff"
              }
              label="Cor do texto do botão personalizada"
              onChange={(color) => setStyle((s) => ({ ...s, buttonText: { auto: false, color } }))}
            />
          </div>
        </div>
      </div>
    </details>
  );
}

// Opção de colunas da grade: diagrama de barras + número, com o mesmo visto
// de seleção dos outros controles.
function ColumnOption({
  count,
  label,
  selected,
  onSelect,
}: {
  count: number;
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={`relative flex h-14 w-16 flex-col items-center justify-center gap-1 rounded-lg border-2 transition-colors ${
        selected ? "border-[var(--accent)]" : "border-[#e2e7df] hover:border-[var(--accent)]"
      }`}
    >
      <span className="flex items-end gap-1" aria-hidden="true">
        {Array.from({ length: count }).map((_, index) => (
          <span
            key={index}
            className={`h-[18px] w-2 rounded-sm ${
              selected ? "bg-[var(--accent)]" : "bg-[#d8dfd5]"
            }`}
          />
        ))}
      </span>
      <span
        className={`text-[9px] font-extrabold ${
          selected ? "text-[var(--accent)]" : "text-[#8b968c]"
        }`}
      >
        {count}
      </span>
      {selected && (
        <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)]">
          <Check size={10} strokeWidth={4} className="text-white" />
        </span>
      )}
    </button>
  );
}

// Quantos produtos ficam lado a lado na grade do cardápio - a mesma grade
// (.product-grid) vale para a página pública e para o /mesa/n.
function GridSection({
  style,
  setStyle,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
}) {
  const mobileOptions: ThemeSettings["grid"]["mobile"][] = [1, 2];
  const desktopOptions: ThemeSettings["grid"]["desktop"][] = [2, 3, 4];
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Colunas do cardápio</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-4">
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">No celular</p>
          <div className="mt-2 flex gap-3">
            {mobileOptions.map((count) => (
              <ColumnOption
                key={`mobile-${count}`}
                count={count}
                label={`No celular: ${count} ${count === 1 ? "coluna" : "colunas"}`}
                selected={style.grid.mobile === count}
                onSelect={() => setStyle((s) => ({ ...s, grid: { ...s.grid, mobile: count } }))}
              />
            ))}
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[var(--muted)]">No computador</p>
          <div className="mt-2 flex gap-3">
            {desktopOptions.map((count) => (
              <ColumnOption
                key={`desktop-${count}`}
                count={count}
                label={`No computador: ${count} colunas`}
                selected={style.grid.desktop === count}
                onSelect={() => setStyle((s) => ({ ...s, grid: { ...s.grid, desktop: count } }))}
              />
            ))}
          </div>
        </div>
        <p className="text-[10px] leading-4 text-[#a0aaa0]">
          Produtos lado a lado na grade do cardápio - vale para a página pública do restaurante e
          para a página da mesa (/mesa/n).
        </p>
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
  const cardColors: { label: string; color: string }[] = [
    { label: "Branco", color: "#ffffff" },
    { label: "Off-white", color: "#f8f8f5" },
    { label: "Creme", color: "#fbf7f0" },
    { label: "Sépia", color: "#f4ece0" },
  ];
  const autoCardBgSelected = style.cardBg.auto;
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
        {cardStyles.map((card) => {
          const selected = style.card === card.value;
          return (
            <button
              key={card.value}
              type="button"
              aria-pressed={selected}
              onClick={() => setStyle((s) => ({ ...s, card: card.value }))}
              className={`relative h-20 w-28 rounded-lg border-2 flex flex-col items-center justify-center gap-2 p-2 transition-colors ${
                selected
                  ? "border-[var(--accent)]"
                  : "border-[#e2e7df] hover:border-[var(--accent)]"
              }`}
            >
              <div
                className={`w-full h-12 rounded-lg flex items-center justify-center ${
                  card.value === "borderless"
                    ? "bg-[#f3f5f1]"
                    : card.value === "elevated"
                      ? "bg-white shadow-[0_8px_18px_rgba(0,0,0,0.14)]"
                      : "border border-[#dfe5dc] bg-white"
                }`}
              >
                <span className="h-1.5 w-10 rounded-full bg-[#e2e7df]" />
              </div>
              <span className="text-[10px] font-medium text-[#5c6b5e]">{card.label}</span>
              {selected && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)]">
                  <Check size={10} strokeWidth={4} className="text-white" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-medium text-[var(--muted)]">Cor de fundo</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={autoCardBgSelected}
            onClick={() => setStyle((s) => ({ ...s, cardBg: { auto: true, color: "" } }))}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg border-2 px-2.5 text-[10px] font-bold transition-transform ${
              autoCardBgSelected
                ? "scale-105 border-[var(--accent)] text-[var(--accent)]"
                : "border-[#e2e7df] text-[#7d8a7f] hover:border-[var(--accent)]"
            }`}
          >
            <span
              className="flex h-4 w-4 items-center justify-center rounded text-[9px] font-extrabold"
              style={{ background: "#ffffff", color: contrastInk("#ffffff") }}
            >
              Aa
            </span>
            Automático
            {autoCardBgSelected && <Check size={11} strokeWidth={4} />}
          </button>
          {cardColors.map((opt) => (
            <ColorSwatch
              key={opt.label}
              color={opt.color}
              label={`Card ${opt.label}`}
              selected={
                !autoCardBgSelected && style.cardBg.color.toLowerCase() === opt.color.toLowerCase()
              }
              onSelect={() =>
                setStyle((s) => ({ ...s, cardBg: { auto: false, color: opt.color } }))
              }
            >
              <span className="text-[11px] font-extrabold">Aa</span>
            </ColorSwatch>
          ))}
          <CustomColorField
            value={!autoCardBgSelected && style.cardBg.color ? style.cardBg.color : "#ffffff"}
            label="Cor do card personalizada"
            onChange={(color) => setStyle((s) => ({ ...s, cardBg: { auto: false, color } }))}
          />
        </div>
        <p className="mt-2 text-[10px] leading-4 text-[#a0aaa0]">
          No automático o cartão contrasta com o fundo do tema escolhido.
        </p>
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
  const textColors: { label: string; color: string }[] = [
    { label: "Branco", color: "#ffffff" },
    { label: "Preto", color: "#000000" },
    { label: "Cinza escuro", color: "#16211c" },
  ];
  const autoTextSelected = style.text.auto;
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
        <button
          type="button"
          aria-pressed={autoTextSelected}
          onClick={() => setStyle((s) => ({ ...s, text: { auto: true, color: "" } }))}
          className={`relative flex h-8 items-center gap-1.5 rounded-lg border-2 px-2.5 text-[10px] font-bold transition-transform ${
            autoTextSelected
              ? "scale-105 border-[var(--accent)] text-[var(--accent)]"
              : "border-[#e2e7df] text-[#7d8a7f] hover:border-[var(--accent)]"
          }`}
        >
          <span
            className="flex h-4 w-4 items-center justify-center rounded text-[9px] font-extrabold"
            style={{ background: style.bg.color, color: contrastInk(style.bg.color) }}
          >
            Aa
          </span>
          Automático
          {autoTextSelected && <Check size={11} strokeWidth={4} />}
        </button>
        {textColors.map((opt) => (
          <ColorSwatch
            key={opt.label}
            color={opt.color}
            label={`Texto ${opt.label}`}
            selected={
              !autoTextSelected && style.text.color.toLowerCase() === opt.color.toLowerCase()
            }
            onSelect={() => setStyle((s) => ({ ...s, text: { auto: false, color: opt.color } }))}
          >
            <span className="text-[11px] font-extrabold">Aa</span>
          </ColorSwatch>
        ))}
        <CustomColorField
          value={!autoTextSelected && style.text.color ? style.text.color : "#202a27"}
          label="Cor do texto personalizada"
          onChange={(color) => setStyle((s) => ({ ...s, text: { auto: false, color } }))}
        />
      </div>
      <p className="mt-2 text-[10px] leading-4 text-[#a0aaa0]">
        No automático o texto contrasta com o fundo escolhido. Vale para títulos, descrições e
        preços.
      </p>
    </details>
  );
}

function BannerOverlaySection({
  style,
  setStyle,
  accent,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  accent: string;
}) {
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Overlay do banner</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-4">
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={style.bannerOverlay.enabled}
            onChange={(event) =>
              setStyle((s) => ({
                ...s,
                bannerOverlay: { ...s.bannerOverlay, enabled: event.target.checked },
              }))
            }
            className="h-4 w-4 accent-[var(--accent)]"
          />
          <span className="text-[11px] font-medium text-[var(--text)]">
            Ativar overlay no banner
          </span>
        </label>
        {!style.bannerOverlay.enabled && (
          <p className="rounded-lg bg-[#f3f5f1] px-3 py-2 text-[10px] leading-4 text-[#7d8a7f]">
            Overlay desligado: o banner aparece sem tinta nenhuma, do jeitinho da foto.
          </p>
        )}
        <div className={style.bannerOverlay.enabled ? "" : "pointer-events-none opacity-45"}>
          <p className="text-[11px] font-medium text-[var(--muted)]">Cor do overlay</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {["#000000", "#1e4433", "#7a1f2b", "#1d4ed8", "#5b21b6", "#0f766e"].map((color) => (
              <ColorSwatch
                key={color}
                color={color}
                label={`Cor do overlay ${color}`}
                selected={style.bannerOverlay.color.toLowerCase() === color.toLowerCase()}
                onSelect={() =>
                  setStyle((s) => ({
                    ...s,
                    bannerOverlay: { ...s.bannerOverlay, color },
                  }))
                }
              />
            ))}
            <CustomColorField
              value={style.bannerOverlay.color}
              label="Cor do overlay personalizada"
              onChange={(color) =>
                setStyle((s) => ({ ...s, bannerOverlay: { ...s.bannerOverlay, color } }))
              }
            />
          </div>
        </div>
        <div className={style.bannerOverlay.enabled ? "" : "pointer-events-none opacity-45"}>
          <p className="text-[11px] font-medium text-[var(--muted)]">
            Opacidade do overlay: {style.bannerOverlay.opacity}%
            {style.bannerOverlay.opacity === 0 && " - sem tinta visível"}
          </p>
          <input
            type="range"
            aria-label="Força do overlay"
            min="0"
            max="100"
            value={style.bannerOverlay.opacity}
            onChange={(event) =>
              setStyle((s) => ({
                ...s,
                bannerOverlay: { ...s.bannerOverlay, opacity: Number(event.target.value) },
              }))
            }
            className="mt-2 w-full accent-[var(--accent)]"
          />
          <div className="mt-1 flex justify-between text-[9px] font-semibold text-[#a0aaa0]">
            <span>mais fraco</span>
            <span>mais forte</span>
          </div>
        </div>
      </div>
    </details>
  );
}

function EntranceImageSection({
  style,
  setStyle,
  restaurantId,
}: {
  style: ThemeSettings;
  setStyle: React.Dispatch<React.SetStateAction<ThemeSettings>>;
  restaurantId: string;
}) {
  return (
    <details className="group">
      <summary className="flex items-center justify-between cursor-pointer list-none">
        <p className="text-[12px] font-semibold">Imagem de entrada (mesa)</p>
        <ChevronDown
          size={16}
          className="text-[var(--muted)] transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-[11px] text-[var(--muted)]">
          Imagem decorativa que aparece na área de entrada da página da mesa (/mesa/n) - no lugar da
          foto padrão do primeiro prato. Deixe vazio para usar a primeira foto do cardápio.
        </p>
        <ImageField
          value={style.entranceImage || ""}
          onChange={(url) => setStyle((s) => ({ ...s, entranceImage: url || null }))}
          restaurantId={restaurantId}
          kind="product"
          label="Imagem de entrada"
          hint="Recomendado: quadrada, 400x400px. Ex: foto de prato principal."
          previewClass="h-24 w-24 rounded-xl"
        />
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
  const [hoursMode, setHoursMode] = useState<"schedule" | "text">(() =>
    parseHoursText(restaurant.hours) || !restaurant.hours.trim() ? "schedule" : "text",
  );
  const [schedule, setSchedule] = useState<WeeklySchedule>(
    () => parseHoursText(restaurant.hours) ?? DEFAULT_SCHEDULE,
  );
  const [phone, setPhone] = useState(restaurant.phone);
  const initialAddress = parseAddress(restaurant.address, restaurant.city);
  const [cep, setCep] = useState(restaurant.cep);
  const [street, setStreet] = useState(initialAddress.street);
  const [addressNumber, setAddressNumber] = useState(initialAddress.number);
  const [complement, setComplement] = useState(initialAddress.complement);
  const [neighborhood, setNeighborhood] = useState(initialAddress.neighborhood);
  const [city, setCity] = useState(initialAddress.city);
  const [stateUf, setStateUf] = useState(initialAddress.state);
  const [socialLinks, setSocialLinks] = useState<SocialLinks>(() =>
    normalizeSocialLinks(restaurant.social_links),
  );
  const [cepBusy, setCepBusy] = useState(false);
  const [cepMessage, setCepMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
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
  // S4 (D12): o preview é "exatamente o que o cliente vê" - mesmo filtro das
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

  const originalAddress = formatAddress(initialAddress);
  const originalCity = formatCity(initialAddress.city, initialAddress.state);
  const nextAddress = formatAddress({
    cep,
    street,
    number: addressNumber,
    complement,
    neighborhood,
    city,
    state: stateUf,
  });
  const nextCity = formatCity(city, stateUf);
  const normalizedSocial = normalizeSocialLinks(socialLinks);
  const descriptionDirty = description.trim() !== restaurant.description;
  const hoursDirty = hours.trim() !== restaurant.hours;
  const addressDirty = nextAddress !== originalAddress || nextCity !== originalCity;
  const phoneDirty = phone.trim() !== restaurant.phone;
  const cepDirty = formatCep(cep) !== restaurant.cep;
  const socialDirty = JSON.stringify(normalizedSocial) !== JSON.stringify(restaurant.social_links);
  const profileDirty =
    descriptionDirty || hoursDirty || addressDirty || phoneDirty || cepDirty || socialDirty;

  const updateSchedule = (day: DayKey, patch: Partial<DaySchedule>) => {
    const next = { ...schedule, [day]: { ...schedule[day], ...patch } };
    setSchedule(next);
    setHours(formatHoursText(next));
  };

  const changeHoursMode = (mode: "schedule" | "text") => {
    if (mode === hoursMode) return;
    if (mode === "schedule") {
      const parsed = parseHoursText(hours);
      if (parsed) {
        setSchedule(parsed);
      } else {
        setSchedule(DEFAULT_SCHEDULE);
        setHours(formatHoursText(DEFAULT_SCHEDULE));
      }
    }
    setHoursMode(mode);
  };

  const lookupAddressFromCep = async () => {
    if (cleanCep(cep).length !== 8) {
      setCepMessage({ tone: "error", text: "Informe um CEP com 8 dígitos." });
      return;
    }
    setCepBusy(true);
    setCepMessage(null);
    const result = await lookupCep(cep);
    setCepBusy(false);
    if (!result.ok) {
      setCepMessage({ tone: "error", text: result.error });
      return;
    }
    if (result.street) setStreet(result.street);
    if (result.neighborhood) setNeighborhood(result.neighborhood);
    if (result.city) setCity(result.city);
    if (result.state) setStateUf(result.state);
    setCep(formatCep(cep));
    setCepMessage({
      tone: "ok",
      text: "Endereço encontrado. Confira o número e o complemento.",
    });
  };

  const saveProfile = async () => {
    if (cleanCep(cep).length > 0 && cleanCep(cep).length !== 8) {
      flash("error", "Informe um CEP com 8 dígitos ou deixe o campo em branco.");
      return;
    }
    if (hoursMode === "schedule") {
      const incomplete = WEEK_DAYS.find(
        (day) => schedule[day.key].open && (!schedule[day.key].from || !schedule[day.key].to),
      );
      if (incomplete) {
        flash("error", `Preencha o horário de ${incomplete.long} ou marque como fechado.`);
        return;
      }
    }
    setBusy("profile");
    const payload: Parameters<typeof updateRestaurantBrand>[0] = {
      restaurantId: restaurant.id,
    };
    if (descriptionDirty) payload.description = description.trim();
    if (hoursDirty) payload.hours = hours.trim();
    if (addressDirty) {
      payload.address = nextAddress;
      payload.city = nextCity;
    }
    if (phoneDirty) payload.phone = phone.trim();
    if (cepDirty) payload.cep = formatCep(cep);
    if (socialDirty) payload.socialLinks = normalizedSocial;
    const error = await updateRestaurantBrand(payload);
    setBusy("");
    if (error) {
      const text = /cep|social_links/i.test(error)
        ? "Para salvar CEP e redes sociais, aplique a migração 37 no Supabase. Os demais dados podem ser salvos sem ela."
        : `Não foi possível salvar: ${error}`;
      return flash("error", text);
    }
    setCep(formatCep(cep));
    setSocialLinks(normalizedSocial);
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

  // As variáveis do tema alimentam o próprio painel (estados de seleção,
  // chevrons, accents dos inputs) - sem a classe `menu`, então o CSS do
  // painel admin continua intacto; só os `var(--...)` ganham valor real.
  const panelVars = themeVars(style, accent);

  return (
    <div className="space-y-6" style={panelVars}>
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
          {restaurant.published ? "Cardápio publicado" : "Rascunho - público não vê"}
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
                É este link que o cliente abre - e o que você compartilha.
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
              href={`https://wa.me/?text=${encodeURIComponent(`${restaurant.name} - cardápio: ${url}`)}`}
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
              Logo, banner, fonte, fundo, botões, cards, colunas e cores - veja antes de publicar.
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
                  <ColorSwatch
                    key={color}
                    color={color}
                    label={`Cor ${color}`}
                    selected={accent.toLowerCase() === color.toLowerCase()}
                    onSelect={() => setAccent(color)}
                  />
                ))}
                <CustomColorField
                  value={accent}
                  label="Cor do cardápio personalizada"
                  onChange={setAccent}
                />
              </div>
            </div>

            {/* Sub-seções do tema */}
            <div className="space-y-4 border-t border-[#eef1ec] pt-4">
              <TypographySection style={style} setStyle={setStyle} accent={accent} />
              <BackgroundSection style={style} setStyle={setStyle} accent={accent} />
              <HeaderSection style={style} setStyle={setStyle} />
              <ButtonSection style={style} setStyle={setStyle} accent={accent} />
              <CardSection style={style} setStyle={setStyle} accent={accent} />
              <GridSection style={style} setStyle={setStyle} />
              <TextSection style={style} setStyle={setStyle} accent={accent} />
              <BannerOverlaySection style={style} setStyle={setStyle} accent={accent} />
              <EntranceImageSection
                style={style}
                setStyle={setStyle}
                restaurantId={restaurant.id}
              />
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
            // A prévia usa as MESMAS classes/variáveis das páginas públicas:
            // o que muda aqui (formato de botão, cards, textos, estampa,
            // overlay) é exatamente o que o cliente vê.
            <div
              className="menu overflow-hidden rounded-xl border"
              style={{ ...themeVars(style, accent), borderColor: "var(--card-border)" }}
            >
              {fontLinkHref(style) && (
                <link rel="stylesheet" href={fontLinkHref(style) as string} />
              )}
              {/* Header - mesma cara do RestaurantHeader (cor própria) */}
              <div
                className="flex items-center justify-between border-b px-4 py-2"
                style={{
                  background: "var(--header-bg)",
                  borderColor: "var(--header-border)",
                  color: "var(--header-fg)",
                }}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                  Pré-visualização
                </span>
                <span className="text-[10px] font-semibold opacity-70">/{restaurant.slug}</span>
              </div>
              {/* Hero - banner + overlay (sem overlay = sem tinta nenhuma) */}
              <div className="relative h-[150px] overflow-hidden">
                {banner ? (
                  <img
                    src={banner}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <div className="absolute inset-0" style={{ background: accent }} />
                )}
                {style.bannerOverlay.enabled && (
                  <div
                    className="absolute inset-0"
                    style={{
                      background: style.bannerOverlay.color,
                      opacity: style.bannerOverlay.opacity / 100,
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
                {/* Chips de categoria - pílula como na página real; a ativa usa
                    a cor de texto do botão */}
                <div className="mb-3 flex gap-1.5 overflow-hidden">
                  {previewCategories.slice(0, 4).map((item, index) => (
                    <span
                      key={item}
                      className="whitespace-nowrap rounded-full px-3 py-1.5 text-[10px] font-bold"
                      style={
                        index === 0
                          ? { background: "var(--btn-bg)", color: "var(--btn-fg)" }
                          : {
                              border: "1px solid var(--card-border)",
                              background: "var(--card-bg)",
                              color: "var(--muted)",
                            }
                      }
                    >
                      {item}
                    </span>
                  ))}
                </div>
                {/* Cards de produto - borda/fundo/sombra do modo escolhido */}
                <div className="space-y-2">
                  {available.slice(0, 3).map((product) => (
                    <div
                      key={product.id}
                      className="flex items-center gap-3 rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-2"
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
                    <p className="empty-state px-3 py-4 text-center text-[11px]">
                      Cadastre produtos para ver aqui.
                    </p>
                  )}
                </div>
                {/* CTA - formato e cor de texto do botão se aplicam aqui */}
                <button
                  type="button"
                  className="mt-4 w-full rounded-xl px-4 py-3 text-center text-[11px] font-bold"
                  style={{ background: "var(--btn-bg)", color: "var(--btn-fg)" }}
                >
                  Escaneie o QR da sua mesa e peça
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-state flex flex-col items-center justify-center gap-3">
              <Eye size={22} className="text-[#a9b5a8]" />
              <p>
                Clique em <strong>Pré-visualizar</strong> para ver exatamente como o cliente enxerga
                o cardápio - antes de publicar.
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

          <div className="rounded-2xl border border-[#edf0ea] bg-[#fbfcfa] p-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[12px] font-bold text-[#354e3b]">
                <Clock3 size={14} /> Horário de funcionamento
              </span>
              <div className="flex rounded-lg border border-[#e1e8df] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => changeHoursMode("schedule")}
                  className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                    hoursMode === "schedule"
                      ? "bg-[#1e4433] text-white"
                      : "text-[#6f7f73] hover:text-[#1e4433]"
                  }`}
                >
                  Por dia
                </button>
                <button
                  type="button"
                  onClick={() => changeHoursMode("text")}
                  className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                    hoursMode === "text"
                      ? "bg-[#1e4433] text-white"
                      : "text-[#6f7f73] hover:text-[#1e4433]"
                  }`}
                >
                  Texto livre
                </button>
              </div>
            </div>
            {hoursMode === "schedule" ? (
              <div className="mt-4 space-y-2.5">
                {WEEK_DAYS.map((day) => {
                  const value = schedule[day.key];
                  return (
                    <div key={day.key} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span className="w-[116px] shrink-0 text-[12px] font-bold text-[#354e3b]">
                        {day.long}
                      </span>
                      <label className="flex w-[86px] shrink-0 cursor-pointer items-center gap-2 text-[11px] font-semibold text-[#5d7062]">
                        <input
                          type="checkbox"
                          checked={value.open}
                          onChange={(event) =>
                            updateSchedule(day.key, { open: event.target.checked })
                          }
                          className="h-4 w-4 accent-[#1e4433]"
                        />
                        {value.open ? "Aberto" : "Fechado"}
                      </label>
                      <div className={`flex items-center gap-2 ${value.open ? "" : "opacity-40"}`}>
                        <input
                          type="time"
                          value={value.from}
                          disabled={!value.open}
                          onChange={(event) =>
                            updateSchedule(day.key, { from: event.target.value })
                          }
                          aria-label={`Abre ${day.long}`}
                          className="input-field h-9 w-[108px] px-2 text-[12px]"
                        />
                        <span className="text-[11px] font-semibold text-[#8a968b]">às</span>
                        <input
                          type="time"
                          value={value.to}
                          disabled={!value.open}
                          onChange={(event) => updateSchedule(day.key, { to: event.target.value })}
                          aria-label={`Fecha ${day.long}`}
                          className="input-field h-9 w-[108px] px-2 text-[12px]"
                        />
                      </div>
                    </div>
                  );
                })}
                <p className="pt-1 text-[11px] leading-5 text-[#8a968b]">
                  Prévia na página pública:{" "}
                  <span className="font-semibold text-[#3d5744]">{formatHoursText(schedule)}</span>
                </p>
              </div>
            ) : (
              <div className="mt-3">
                <input
                  value={hours}
                  onChange={(event) => setHours(event.target.value)}
                  maxLength={120}
                  placeholder="Ex: Seg a Sex, 18h às 23h · Sáb e Dom, 12h às 23h"
                  className="input-field w-full"
                />
                <p className="mt-1.5 text-[11px] leading-5 text-[#8a968b]">
                  Use “·” para separar faixas. Ao voltar para “Por dia”, tentamos interpretar o
                  texto; se não reconhecer, começamos com um horário padrão.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#edf0ea] bg-[#fbfcfa] p-4 md:col-span-2">
            <div className="flex items-center gap-2 text-[12px] font-bold text-[#354e3b]">
              <MapPin size={14} /> Endereço
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <label htmlFor="profile-cep" className="block text-[11px] font-bold text-[#526a58]">
                  CEP
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="profile-cep"
                    value={cep}
                    onChange={(event) => {
                      setCep(formatCep(event.target.value));
                      setCepMessage(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void lookupAddressFromCep();
                      }
                    }}
                    maxLength={9}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    placeholder="00000-000"
                    className="input-field w-full"
                  />
                  <button
                    type="button"
                    onClick={() => void lookupAddressFromCep()}
                    disabled={cepBusy}
                    className="btn-secondary min-h-[42px] shrink-0 px-3 text-[11px]"
                  >
                    {cepBusy ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Search size={14} />
                    )}
                    {cepBusy ? "Buscando..." : "Buscar"}
                  </button>
                </div>
              </div>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-4">
                Rua / avenida
                <input
                  value={street}
                  onChange={(event) => setStreet(event.target.value)}
                  maxLength={120}
                  placeholder="Ex: Rua das Flores"
                  className="input-field mt-1.5 w-full"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-1">
                Número
                <input
                  value={addressNumber}
                  onChange={(event) => setAddressNumber(event.target.value)}
                  maxLength={12}
                  placeholder="120"
                  className="input-field mt-1.5 w-full"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-2">
                Complemento
                <input
                  value={complement}
                  onChange={(event) => setComplement(event.target.value)}
                  maxLength={60}
                  placeholder="Sala 2, fundos..."
                  className="input-field mt-1.5 w-full"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-3">
                Bairro
                <input
                  value={neighborhood}
                  onChange={(event) => setNeighborhood(event.target.value)}
                  maxLength={80}
                  placeholder="Centro"
                  className="input-field mt-1.5 w-full"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-4">
                Cidade
                <input
                  value={city}
                  onChange={(event) => setCity(event.target.value)}
                  maxLength={80}
                  placeholder="São Paulo"
                  className="input-field mt-1.5 w-full"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#526a58] sm:col-span-2">
                UF
                <input
                  value={stateUf}
                  onChange={(event) =>
                    setStateUf(
                      event.target.value
                        .replace(/[^a-zA-Z]/g, "")
                        .toUpperCase()
                        .slice(0, 2),
                    )
                  }
                  maxLength={2}
                  placeholder="SP"
                  className="input-field mt-1.5 w-full uppercase"
                />
              </label>
            </div>
            {cepMessage && (
              <p
                className={`mt-2 text-[11px] font-semibold ${
                  cepMessage.tone === "ok" ? "text-[#2f6b45]" : "text-[#b4552f]"
                }`}
              >
                {cepMessage.text}
              </p>
            )}
            <p className="mt-2 text-[11px] leading-5 text-[#8a968b]">
              Digite o CEP e clique em Buscar para preencher rua, bairro e cidade sem sair desta
              página.
            </p>
          </div>

          <label className="block text-[12px] font-bold text-[#354e3b] md:col-span-2">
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

          <div className="rounded-2xl border border-[#edf0ea] bg-[#fbfcfa] p-4 md:col-span-2">
            <div className="flex items-center gap-2 text-[12px] font-bold text-[#354e3b]">
              <Share2 size={14} /> Redes sociais{" "}
              <span className="font-normal text-[#9aa59a]">(opcional)</span>
            </div>
            <p className="mt-1 text-[11px] leading-5 text-[#8a968b]">
              Cole o link ou digite o @perfil. Os links aparecem na página pública.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {SOCIAL_NETWORKS.map((network) => {
                const Icon = SOCIAL_ICONS[network.key];
                return (
                  <label key={network.key} className="block text-[11px] font-bold text-[#526a58]">
                    <span className="flex items-center gap-2">
                      <Icon size={14} /> {network.label}
                    </span>
                    <input
                      value={socialLinks[network.key]}
                      onChange={(event) =>
                        setSocialLinks((current) => ({
                          ...current,
                          [network.key]: event.target.value,
                        }))
                      }
                      onBlur={(event) =>
                        setSocialLinks((current) => ({
                          ...current,
                          [network.key]: normalizeSocialUrl(network.key, event.target.value),
                        }))
                      }
                      maxLength={240}
                      placeholder={network.placeholder}
                      className="input-field mt-1.5 w-full"
                    />
                  </label>
                );
              })}
            </div>
          </div>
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

      <SocialMediaManager
        restaurantId={restaurant.id}
        products={products}
        disabled={!canEdit}
      />
    </div>
  );
}
