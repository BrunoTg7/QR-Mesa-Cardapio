import { useRef, useState } from "react";
import { ImageIcon, Link2, Loader2, X } from "lucide-react";
import { uploadRestaurantAsset } from "./lib/realdata";

type Props = {
  value: string;
  onChange: (url: string) => void;
  restaurantId: string;
  kind: "logo" | "banner" | "product";
  label: string;
  hint?: string;
  previewClass?: string;
};

// Campo de imagem único do painel: envia arquivo pro Storage (ou cola uma
// URL) e devolve a URL pública que o banco guarda.
export default function ImageField({
  value,
  onChange,
  restaurantId,
  kind,
  label,
  hint,
  previewClass = "h-28 w-full",
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState(value);

  const pick = () => fileRef.current?.click();

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setNotice("");
    setBusy(true);
    const result = await uploadRestaurantAsset({ restaurantId, file, kind });
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    onChange(result.url);
    setUrlDraft(result.url);
    setNotice(result.notice ?? "Imagem convertida para WebP.");
  };

  return (
    <div>
      <p className="text-[12px] font-semibold">{label}</p>
      <div
        className={`mt-2 flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#d7dfd4] bg-[#f7f9f5] ${previewClass}`}
      >
        {value ? (
          <img src={value} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-[11px] text-[#9aa79b]">
            <ImageIcon size={19} /> Nenhuma imagem ainda
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={pick}
          disabled={busy}
          className="btn-secondary min-h-[38px] text-[11px]"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
          {busy ? "Otimizando..." : value ? "Trocar imagem" : "Enviar imagem"}
        </button>
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setUrlDraft("");
              setError("");
              setNotice("");
            }}
            className="flex items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold text-[#a2ab9f] hover:text-[#c56b59]"
          >
            <X size={13} /> Remover
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowUrl((open) => !open)}
          className="flex items-center gap-1 px-2 py-2 text-[11px] font-semibold text-[#6e8a72] hover:underline"
        >
          <Link2 size={13} /> Usar um link
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={(event) => {
          void onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {showUrl && (
        <input
          type="url"
          placeholder="https://..."
          value={urlDraft}
          onChange={(event) => setUrlDraft(event.target.value)}
          onBlur={() => onChange(urlDraft.trim())}
          className="input-field mt-2 w-full"
        />
      )}
      {hint && !error && <p className="mt-2 text-[11px] leading-5 text-[#a0aaa0]">{hint}</p>}
      {notice && !error && (
        <p
          role="status"
          className="mt-2 rounded-lg bg-[#f1f8ef] px-3 py-2 text-[11px] font-semibold text-[#3d7549]"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-2 rounded-lg bg-[#fff1ed] px-3 py-2 text-[11px] text-[#ba604d]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
