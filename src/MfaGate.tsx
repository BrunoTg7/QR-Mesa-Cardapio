import { useState } from "react";
import { LogOut, ShieldCheck } from "lucide-react";
import { confirmMfa } from "./lib/auth";

type Props = {
  factorId: string;
  onVerified: () => void;
  onLogout: () => void;
};

export default function MfaGate({ factorId, onVerified, onLogout }: Props) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const failure = await confirmMfa(factorId, code);
      if (failure) {
        setError(failure);
        return;
      }
      setCode("");
      onVerified();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#17382a] px-5 py-12">
      <div className="w-full max-w-[430px] rounded-2xl bg-white p-7 shadow-2xl sm:p-9">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf7e9] text-[#3e774a]">
          <ShieldCheck size={22} />
        </span>

        <h1 className="mt-5 font-['Manrope'] text-[26px] font-extrabold leading-tight tracking-[-0.05em] text-[#1e3d2c]">
          Verificação em duas etapas
        </h1>
        <p className="mt-2 text-[13px] leading-6 text-[#849388]">
          Abra o aplicativo autenticador vinculado a esta conta e digite o código de 6 dígitos.
        </p>

        <form onSubmit={submit} className="mt-6">
          <label className="block text-[12px] font-bold text-[#354e3b]" htmlFor="mfa-code">
            Código de verificação
            <input
              id="mfa-code"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              placeholder="000000"
              className="input-field mt-2 w-full text-center font-['Manrope'] text-[24px] font-bold tracking-[0.4em]"
            />
          </label>

          {error && (
            <p className="mt-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || code.length !== 6}
            className="btn-primary mt-5 w-full"
          >
            {busy ? "Verificando..." : "Verificar e entrar"}
          </button>
        </form>

        <button
          onClick={onLogout}
          className="mt-5 flex items-center gap-2 text-[12px] font-semibold text-[#7f8f82] hover:text-[#ba604d]"
        >
          <LogOut size={15} /> Sair da conta
        </button>
      </div>
    </div>
  );
}
