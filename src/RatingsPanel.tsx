// Painel "Avaliações" do Manager.
//
// Fecha o ciclo do NPS (S6): o cliente já nota a mesa (1-5) + comentário na
// tela "thanks" e grava em `nps_ratings`. Este painel é a leitura que faltava
// - o restaurante enxerga a média, a distribuição (1★ a 5★) e os comentários
// recentes. Sem edição: avaliação é do cliente, só leitura.
import { useEffect, useMemo, useState } from "react";
import { MessageSquare, Star, ThumbsUp } from "lucide-react";
import { fetchNpsRatings, type NpsRating } from "./lib/realdata";

type Props = {
  restaurantId: string;
  /**
   * Mesas do restaurante, para mostrar o número da mesa em vez do uuid.
   * `nps_ratings.table_id` guarda o `uid` (uuid) da mesa; `id` é o número
   * de exibição.
   */
  tables?: { id: number; uid?: string }[];
};

const STAR_LABELS: Record<number, string> = {
  1: "Péssimo",
  2: "Ruim",
  3: "Regular",
  4: "Bom",
  5: "Excelente",
};

function Stars({ score, size = 14 }: { score: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${score} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          className={n <= score ? "fill-[#e7ac40] text-[#e7ac40]" : "text-[#d8ddd6]"}
        />
      ))}
    </span>
  );
}

export default function RatingsPanel({ restaurantId, tables = [] }: Props) {
  const [ratings, setRatings] = useState<NpsRating[] | null>(null);

  useEffect(() => {
    let alive = true;
    setRatings(null);
    void fetchNpsRatings(restaurantId).then((data) => {
      if (alive) setRatings(data);
    });
    return () => {
      alive = false;
    };
  }, [restaurantId]);

  const stats = useMemo(() => {
    const list = ratings ?? [];
    const total = list.length;
    const sum = list.reduce((acc, r) => acc + r.score, 0);
    const average = total > 0 ? sum / total : 0;
    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of list) distribution[r.score] = (distribution[r.score] ?? 0) + 1;
    const promoters = distribution[4] + distribution[5];
    const nps = total > 0 ? Math.round((promoters / total) * 100) : 0;
    return { total, average, distribution, nps };
  }, [ratings]);

  const tableNumber = (tableId: string) => tables.find((t) => t.uid === tableId)?.id ?? null;

  const formatDate = (iso: string) => {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "--";
    return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  };

  if (ratings === null) {
    return (
      <div>
        <h2 className="section-title">Avaliações dos clientes</h2>
        <p className="mt-4 text-[12px] text-[#9aa59a]">Carregando avaliações...</p>
      </div>
    );
  }

  if (!stats.total) {
    return (
      <div>
        <h2 className="section-title">Avaliações dos clientes</h2>
        <p className="mt-1 text-[12px] text-[#9aa59a]">
          Quando o cliente fecha a conta na mesa, ele pode avaliar o atendimento.
        </p>
        <div className="mt-6 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[#dfe6dc] bg-[#fbfcfa] p-10 text-center">
          <ThumbsUp size={26} className="text-[#a9b5a8]" />
          <p className="text-[13px] font-semibold text-[#5f6b61]">Nenhuma avaliação ainda.</p>
          <p className="max-w-[380px] text-[11px] leading-5 text-[#9aa59a]">
            As notas (1 a 5 estrelas) e comentários aparecem aqui assim que os clientes fecharem a
            conta pelo QR da mesa.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5">
        <h2 className="section-title">Avaliações dos clientes</h2>
        <p className="mt-1 text-[12px] text-[#9aa59a]">
          Notas e comentários que os clientes dão ao fechar a conta na mesa.
        </p>
      </div>

      {/* Resumo: média + total + % promotores */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#a3ada4]">
            Nota média
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[32px] font-extrabold leading-none text-[#1e3d2c]">
              {stats.average.toFixed(1)}
            </span>
            <span className="text-[13px] font-semibold text-[#9aa59a]">/ 5</span>
          </div>
          <div className="mt-2">
            <Stars score={Math.round(stats.average)} size={16} />
          </div>
        </div>
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#a3ada4]">
            Total de avaliações
          </p>
          <p className="mt-2 text-[32px] font-extrabold leading-none text-[#1e3d2c]">
            {stats.total}
          </p>
          <p className="mt-2 text-[11px] text-[#9aa59a]">notas recebidas nas mesas</p>
        </div>
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#a3ada4]">
            Clientes satisfeitos
          </p>
          <p className="mt-2 text-[32px] font-extrabold leading-none text-[#315e40]">
            {stats.nps}%
          </p>
          <p className="mt-2 text-[11px] text-[#9aa59a]">deram 4 ou 5 estrelas</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,300px)_1fr]">
        {/* Distribuição 5→1 */}
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
          <h3 className="mb-4 text-[13px] font-bold text-[#1f3b2a]">Distribuição das notas</h3>
          <div className="space-y-2.5">
            {[5, 4, 3, 2, 1].map((score) => {
              const count = stats.distribution[score] ?? 0;
              const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              return (
                <div key={score} className="flex items-center gap-3">
                  <span className="flex w-12 shrink-0 items-center gap-1 text-[12px] font-bold text-[#5f6b61]">
                    {score}
                    <Star size={12} className="fill-[#e7ac40] text-[#e7ac40]" />
                  </span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#eef1ec]">
                    <div
                      className="h-full rounded-full bg-[#86ad82]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-10 shrink-0 text-right text-[11px] font-semibold text-[#9aa59a]">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Comentários recentes */}
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
          <h3 className="mb-4 flex items-center gap-2 text-[13px] font-bold text-[#1f3b2a]">
            <MessageSquare size={15} /> Comentários recentes
          </h3>
          <ul className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
            {ratings
              .filter((r) => r.comment.trim().length > 0)
              .slice(0, 30)
              .map((r) => {
                const number = tableNumber(r.table_id);
                return (
                  <li key={r.id} className="rounded-xl border border-[#eef1ec] bg-[#fbfcfa] p-3.5">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <Stars score={r.score} size={13} />
                      <span className="text-[10.5px] font-semibold text-[#a3ada4]">
                        {number !== null ? `Mesa ${String(number).padStart(2, "0")}` : "Mesa"}
                        {r.guest_name ? ` · ${r.guest_name}` : ""} · {formatDate(r.created_at)}
                      </span>
                    </div>
                    <p className="text-[12.5px] leading-5 text-[#40503f]">"{r.comment}"</p>
                  </li>
                );
              })}
            {ratings.filter((r) => r.comment.trim().length > 0).length === 0 && (
              <li className="rounded-xl border border-dashed border-[#dfe6dc] p-6 text-center text-[12px] text-[#9aa59a]">
                Nenhum comentário por enquanto - só notas.
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
