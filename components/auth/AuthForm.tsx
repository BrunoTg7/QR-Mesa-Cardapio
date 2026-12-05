"use client";

import { useState, FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";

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
    description: "Informe o e-mail da sua conta e enviaremos um link para você criar uma nova senha.",
    action: "Enviar link de recuperação",
  },
  reset: {
    eyebrow: "NOVA SENHA",
    title: "Escolha uma nova senha.",
    description: "Defina uma senha forte para proteger o acesso à sua conta.",
    action: "Salvar nova senha",
  },
};

interface AuthFormProps {
  mode: AuthMode;
}

export default function AuthForm({ mode }: AuthFormProps) {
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

  const copy = AUTH_COPY[mode];
  const resetPending = reset && false;
  const resetInvalid = false;
  const resetReady = true;
  const hideForm = (reset && (resetPending || resetInvalid || delivered)) || (forgot && delivered);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (busy) return;

    if (forgot) {
      setBusy(true);
      try {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (data.error) {
          setError(data.error);
          return;
        }
        setDelivered(true);
        setSuccess("Se este e-mail tiver uma conta, enviamos um link de recuperação. Confira a caixa de entrada e o spam.");
      } catch {
        setError("Erro de conexão. Tente novamente.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (reset) {
      if (password !== confirm) {
        setError("A confirmação não corresponde à nova senha.");
        return;
      }
      setBusy(true);
      try {
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (data.error) {
          setError(data.error);
          return;
        }
        setDelivered(true);
        setSuccess("Senha alterada com sucesso.");
        setTimeout(() => window.location.href = "/login?message=Senha alterada com sucesso", 1500);
      } catch {
        setError("Erro de conexão. Tente novamente.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (signup) {
      if (!consent) {
        setError("Aceite os termos para continuar.");
        return;
      }
      setBusy(true);
      try {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, name, restaurantName: name || "Meu Restaurante", plan: "basico", termsAccepted: consent }),
        });
        const data = await res.json();
        if (data.error) {
          setError(data.error);
          return;
        }
        if (data.needsConfirmation) {
          window.location.href = "/login?message=Confirme seu e-mail";
        } else {
          window.location.href = "/app/customer";
        }
      } catch {
        setError("Erro de conexão. Tente novamente.");
      } finally {
        setBusy(false);
      }
      return;
    }

    // login
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        return;
      }
      window.location.href = "/app/customer";
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-[400px]">
      <span className="eyebrow">{copy.eyebrow}</span>
      <h1 className="mt-3 font-['Manrope'] text-[36px] font-extrabold leading-tight tracking-[-0.055em] text-[#1e3d2c] sm:text-[43px]">
        {copy.title}
      </h1>
      <p className="mt-3 max-w-[440px] text-[13px] leading-6 text-[#617460]">
        {copy.description}
      </p>

      {success && (
        <div className="mt-4 rounded-lg bg-[#f0fff4] px-3 py-2 text-[12px] text-[#2c6c42]" role="status">
          {success}
        </div>
      )}

      {!hideForm && (
        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          {signup && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-[#334b39]">Nome do restaurante</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Casa do Pátio"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "auth-error" : undefined}
                className="input-field"
                required
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-[#334b39]">E-mail</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@restaurante.com"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "auth-error" : undefined}
              className="input-field"
              required
              autoComplete={signup ? "email" : "username"}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-[#334b39]">Senha</span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "auth-error" : undefined}
                className="input-field pr-12"
                required
                autoComplete={signup ? "new-password" : "current-password"}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8d9a8e] hover:text-[#334b39]"
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          {signup && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-[#334b39]">Confirmar senha</span>
              <input
                type={showPassword ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Confirme sua senha"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "auth-error" : undefined}
                className="input-field pr-12"
                required
                autoComplete="new-password"
              />
            </label>
          )}

          {signup && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[#cdd8c9] bg-white text-[#204a34] focus:ring-2 focus:ring-[#c8f179]"
                required
              />
              <span className="text-[12px] text-[#617460]">
                Li e concordo com os <a href="/termos" className="underline hover:text-[#2c6c42]">Termos de Uso</a> e a{" "}
                <a href="/privacidade" className="underline hover:text-[#2c6c42]">Política de Privacidade</a>.
              </span>
            </label>
          )}

          {error && (
            <p id="auth-error" role="alert" className="rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full btn-primary py-3.5 disabled:opacity-50"
          >
            {busy ? "Aguarde..." : copy.action}
          </button>
        </form>
      )}

      {(forgot || reset) && delivered && (
        <div className="mt-6 text-center">
          <p className="text-[13px] leading-5 text-[#617460]">
            {forgot ? "Verifique seu e-mail para continuar." : "Redirecionando para o login..."}
          </p>
        </div>
      )}

      {!signup && !forgot && !reset && (
        <p className="mt-4 text-center text-[13px] text-[#617460]">
          Não tem conta? <button onClick={() => window.location.href = "/cadastro"} className="font-semibold text-[#2c6c42] hover:underline">Criar grátis</button>
        </p>
      )}

      {signup && (
        <p className="mt-4 text-center text-[13px] text-[#617460]">
          Já tem conta? <button onClick={() => window.location.href = "/login"} className="font-semibold text-[#2c6c42] hover:underline">Entrar</button>
        </p>
      )}

      {(forgot || reset) && (
        <p className="mt-4 text-center text-[13px] text-[#617460]">
          Voltar para <button onClick={() => window.location.href = "/login"} className="font-semibold text-[#2c6c42] hover:underline">Entrar</button>
        </p>
      )}
    </div>
  );
}