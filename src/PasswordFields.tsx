import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { passwordError } from "./lib/auth";

export default function PasswordFields({
  label,
  value,
  onChange,
  autoComplete = "new-password",
  placeholder = "Sua nova senha",
  required = true,
  className = "mt-2",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const id = useId();
  // Acessibilidade (auditoria 2026-10-29, D-8): o aviso de regra/erro é
  // sempre visível — associado via aria-describedby para o leitor de tela
  // anunciar a regra junto ao campo.
  const hintId = `${id}-hint`;
  const [visible, setVisible] = useState(false);
  const error = value ? passwordError(value) : null;
  const hint = "8+ caracteres, 1 maiúscula, 1 número e 1 símbolo.";
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[12px] font-bold text-[#354e3b]">
        {label}
      </label>
      <div className="relative mt-2">
        <input
          id={id}
          required={required}
          minLength={8}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-invalid={error !== null}
          aria-describedby={hintId}
          className="input-field w-full pr-12"
        />
        <button
          type="button"
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          onClick={() => setVisible(!visible)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8f9b8f]"
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      <p
        id={hintId}
        className={`mt-1.5 text-[11px] leading-4 ${error ? "font-semibold text-[#ba604d]" : "text-[#97a398]"}`}
      >
        {error ?? hint}
      </p>
    </div>
  );
}
