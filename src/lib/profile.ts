// Perfil público do restaurante: horário estruturado, endereço/CEP e redes
// sociais. Helpers puros para o MenuStudio e a página pública compartilharem
// a mesma normalização (e para os testes não dependerem do DOM).

export const SOCIAL_NETWORKS = [
  {
    key: "instagram",
    label: "Instagram",
    placeholder: "@seurestaurante",
    prefix: "https://instagram.com/",
  },
  {
    key: "facebook",
    label: "Facebook",
    placeholder: "facebook.com/seurestaurante",
    prefix: "https://facebook.com/",
  },
  {
    key: "tiktok",
    label: "TikTok",
    placeholder: "@seurestaurante",
    prefix: "https://tiktok.com/@",
  },
  {
    key: "youtube",
    label: "YouTube",
    placeholder: "@seucanal",
    prefix: "https://youtube.com/@",
  },
] as const;

export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number]["key"];
export type SocialLinks = Record<SocialNetwork, string>;

export const EMPTY_SOCIAL_LINKS: SocialLinks = {
  instagram: "",
  facebook: "",
  tiktok: "",
  youtube: "",
};

export function normalizeSocialUrl(network: SocialNetwork, raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  const meta = SOCIAL_NETWORKS.find((item) => item.key === network);
  if (!meta) return "";

  if (value.startsWith("//")) return normalizeSocialUrl(network, `https:${value}`);
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:/i.test(value)) return "";
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      return url.toString().replace(/\/$/, "");
    } catch {
      return "";
    }
  }

  const explicitHandle = value.startsWith("@");
  const handle = value.replace(/^@+/, "").replace(/^\/+/, "").trim();
  if (!handle || /\s/.test(handle)) return "";
  if (!explicitHandle && handle.includes(".")) return `https://${handle.replace(/^\/+/, "")}`;
  return `${meta.prefix}${encodeURI(handle)}`;
}

export function normalizeSocialLinks(raw: unknown): SocialLinks {
  const source =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const links = { ...EMPTY_SOCIAL_LINKS };
  for (const network of SOCIAL_NETWORKS) {
    const value = source[network.key];
    links[network.key] = typeof value === "string" ? normalizeSocialUrl(network.key, value) : "";
  }
  return links;
}

export function socialLinksForDisplay(links: SocialLinks | null | undefined) {
  const normalized = normalizeSocialLinks(links);
  return SOCIAL_NETWORKS.map((network) => ({
    ...network,
    url: normalized[network.key],
  })).filter((item) => item.url.length > 0);
}

// ---------------------------------------------------------------- horário

export const WEEK_DAYS = [
  { key: "mon", short: "Seg", long: "Segunda-feira" },
  { key: "tue", short: "Ter", long: "Terça-feira" },
  { key: "wed", short: "Qua", long: "Quarta-feira" },
  { key: "thu", short: "Qui", long: "Quinta-feira" },
  { key: "fri", short: "Sex", long: "Sexta-feira" },
  { key: "sat", short: "Sáb", long: "Sábado" },
  { key: "sun", short: "Dom", long: "Domingo" },
] as const;

export type DayKey = (typeof WEEK_DAYS)[number]["key"];
export type DaySchedule = { open: boolean; from: string; to: string };
export type WeeklySchedule = Record<DayKey, DaySchedule>;

const defaultSchedule = (): WeeklySchedule => ({
  mon: { open: true, from: "18:00", to: "23:00" },
  tue: { open: true, from: "18:00", to: "23:00" },
  wed: { open: true, from: "18:00", to: "23:00" },
  thu: { open: true, from: "18:00", to: "23:00" },
  fri: { open: true, from: "18:00", to: "23:00" },
  sat: { open: true, from: "12:00", to: "23:00" },
  sun: { open: true, from: "12:00", to: "23:00" },
});

export const DEFAULT_SCHEDULE: WeeklySchedule = defaultSchedule();

const DAY_ALIASES: Record<string, DayKey> = {
  seg: "mon",
  segunda: "mon",
  ter: "tue",
  terca: "tue",
  qua: "wed",
  quarta: "wed",
  qui: "thu",
  quinta: "thu",
  sex: "fri",
  sexta: "fri",
  sab: "sat",
  sabado: "sat",
  dom: "sun",
  domingo: "sun",
};

const stripAccents = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const ALL_DAYS: DayKey[] = WEEK_DAYS.map((day) => day.key);

function parseDayToken(token: string): DayKey | null {
  const clean = stripAccents(token)
    .replace(/\bfeira\b/g, "")
    .replace(/[^a-z]/g, "")
    .trim();
  if (!clean) return null;
  return DAY_ALIASES[clean] ?? null;
}

function parseDaysPart(part: string): DayKey[] | null {
  const normalized = stripAccents(part).trim();
  if (!normalized) return null;
  if (/^(todos os dias|diariamente|todos os dias da semana)$/.test(normalized)) {
    return [...ALL_DAYS];
  }

  const chunks = normalized
    .replace(/\s+e\s+/g, ",")
    .split(",")
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  if (!chunks.length) return null;

  const result = new Set<DayKey>();
  for (const chunk of chunks) {
    const range = chunk.match(/^(.+?)\s+(?:a|ate|ao|à|até)\s+(.+)$/i);
    if (range) {
      const from = parseDayToken(range[1]);
      const to = parseDayToken(range[2]);
      if (!from || !to) return null;
      const start = ALL_DAYS.indexOf(from);
      const end = ALL_DAYS.indexOf(to);
      for (let index = start; index !== end; index = (index + 1) % 7) {
        result.add(ALL_DAYS[index]);
      }
      result.add(to);
      continue;
    }
    const day = parseDayToken(chunk);
    if (!day) return null;
    result.add(day);
  }
  return result.size ? ALL_DAYS.filter((day) => result.has(day)) : null;
}

function parseTime(raw: string): string | null {
  const value = stripAccents(raw).replace(/\s+/g, "").trim();
  const match = value.match(/^(\d{1,2})(?:[h:](\d{2})?)?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseHoursRange(part: string): { from: string; to: string } | "closed" | null {
  const normalized = stripAccents(part).trim();
  if (!normalized) return null;
  if (/^fechado/.test(normalized)) return "closed";

  const cleaned = normalized.replace(/^(?:das?|de)\s+/, "").trim();
  const pieces = cleaned
    .split(/\s+(?:as|a|ate)\s+|\s*[-–—]\s*/i)
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length !== 2) return null;
  const from = parseTime(pieces[0]);
  const to = parseTime(pieces[1]);
  if (!from || !to) return null;
  return { from, to };
}

export function parseHoursText(text: string): WeeklySchedule | null {
  const source = text.trim();
  if (!source) return null;
  if (/^fechado$/i.test(stripAccents(source).trim())) {
    return Object.fromEntries(
      ALL_DAYS.map((day) => [day, { open: false, from: "18:00", to: "23:00" }]),
    ) as WeeklySchedule;
  }
  const segments = source
    .split(/\s*[·•|;\n]\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (!segments.length) return null;

  const schedule = Object.fromEntries(
    ALL_DAYS.map((day) => [day, { open: false, from: "18:00", to: "23:00" }]),
  ) as WeeklySchedule;

  for (const segment of segments) {
    const comma = segment.lastIndexOf(",");
    if (comma < 0) return null;
    const days = parseDaysPart(segment.slice(0, comma));
    const hours = parseHoursRange(segment.slice(comma + 1));
    if (!days || !hours) return null;
    for (const day of days) {
      schedule[day] =
        hours === "closed"
          ? { open: false, from: schedule[day].from, to: schedule[day].to }
          : { open: true, from: hours.from, to: hours.to };
    }
  }
  return schedule;
}

function formatTime(time: string): string {
  const match = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return "--";
  const [, hour, minute] = match;
  return minute === "00" ? `${Number(hour)}h` : `${Number(hour)}h${minute}`;
}

function formatDayGroup(days: DayKey[]): string {
  if (days.length === 7) return "Todos os dias";
  const first = WEEK_DAYS.find((day) => day.key === days[0])!;
  const last = WEEK_DAYS.find((day) => day.key === days[days.length - 1])!;
  if (days.length === 1) return first.short;
  if (days.length === 2) return `${first.short} e ${last.short}`;
  return `${first.short} a ${last.short}`;
}

export function formatHoursText(schedule: WeeklySchedule): string {
  const groups: { days: DayKey[]; signature: string; day: DaySchedule }[] = [];
  for (const day of ALL_DAYS) {
    const value = schedule[day];
    const signature = value.open ? `open:${value.from}:${value.to}` : "closed";
    const current = groups[groups.length - 1];
    if (current && current.signature === signature) {
      current.days.push(day);
    } else {
      groups.push({ days: [day], signature, day: value });
    }
  }
  if (groups.length === 1 && groups[0].signature === "closed") return "Fechado";
  return groups
    .map((group) => {
      const hours = group.day.open
        ? `${formatTime(group.day.from)} às ${formatTime(group.day.to)}`
        : "fechado";
      return `${formatDayGroup(group.days)}, ${hours}`;
    })
    .join(" · ");
}

// ---------------------------------------------------------------- endereço

export type AddressParts = {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
};

export function cleanCep(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8);
}

export function formatCep(value: string): string {
  const digits = cleanCep(value);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

export function parseAddress(address: string, city: string | null): AddressParts {
  const source = address.trim().replace(/\s*[—–]\s*/g, " - ");
  const blocks = source
    .split(/\s+-\s+/)
    .map((block) => block.trim())
    .filter(Boolean);
  const first = blocks[0] ?? "";
  const firstParts = first
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  let number = "";
  if (firstParts.length >= 2 && /^\d+[A-Za-z]?$/.test(firstParts[firstParts.length - 1])) {
    number = firstParts.pop() ?? "";
  }
  const street = firstParts.join(", ");
  const neighborhood = blocks.slice(1).join(" - ");
  const cityRaw = (city ?? "").trim();
  const cityMatch = cityRaw.match(/^(.*?)\s*[/-]\s*([A-Za-z]{2})$/);
  return {
    cep: "",
    street,
    number,
    complement: "",
    neighborhood,
    city: cityMatch ? cityMatch[1].trim() : cityRaw,
    state: cityMatch ? cityMatch[2].toUpperCase() : "",
  };
}

export function formatAddress(parts: AddressParts): string {
  const line1 = [parts.street.trim(), parts.number.trim()].filter(Boolean).join(", ");
  const withComplement = [line1, parts.complement.trim()].filter(Boolean).join(", ");
  return [withComplement, parts.neighborhood.trim()].filter(Boolean).join(" - ");
}

export function formatCity(city: string, state: string): string {
  const cleanCity = city.trim();
  const cleanState = state.trim().toUpperCase();
  if (!cleanCity) return "";
  return cleanState ? `${cleanCity}/${cleanState}` : cleanCity;
}

export function displayAddress(address: string, city: string | null | undefined): string {
  const cleanAddress = address.trim();
  const cleanCity = (city ?? "").trim();
  if (!cleanAddress) return cleanCity;
  if (!cleanCity) return cleanAddress;
  const normalizedAddress = stripAccents(cleanAddress);
  const normalizedCity = stripAccents(cleanCity);
  return normalizedAddress.includes(normalizedCity)
    ? cleanAddress
    : `${cleanAddress} - ${cleanCity}`;
}

export function fullDisplayAddress(
  address: string,
  city: string | null | undefined,
  cep: string,
): string {
  const parts = [displayAddress(address, city), cep.trim() ? `CEP ${formatCep(cep)}` : ""].filter(
    Boolean,
  );
  return parts.join(" · ");
}

export type CepLookupResult =
  | {
      ok: true;
      street: string;
      neighborhood: string;
      city: string;
      state: string;
    }
  | { ok: false; error: string };

export async function lookupCep(cep: string): Promise<CepLookupResult> {
  const digits = cleanCep(cep);
  if (digits.length !== 8) {
    return { ok: false, error: "Informe um CEP com 8 dígitos." };
  }
  try {
    const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
    if (!response.ok) throw new Error("cep_unavailable");
    const data = (await response.json()) as {
      erro?: boolean;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };
    if (data.erro) {
      return {
        ok: false,
        error: "CEP não encontrado. Confira o número ou preencha o endereço manualmente.",
      };
    }
    return {
      ok: true,
      street: data.logradouro?.trim() ?? "",
      neighborhood: data.bairro?.trim() ?? "",
      city: data.localidade?.trim() ?? "",
      state: data.uf?.trim().toUpperCase() ?? "",
    };
  } catch {
    return {
      ok: false,
      error: "Não foi possível consultar o CEP agora. Preencha o endereço manualmente.",
    };
  }
}
