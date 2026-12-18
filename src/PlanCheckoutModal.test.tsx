// Modal de checkout transparente (spec 2026-10-23): cartão 100% no site via
// SDK do Mercado Pago + aba Pix/boleto caindo no checkout hospedado. O SDK e
// a rede são injetados (vi.mock de ./lib/mpSdk e ./lib/realdata) — o teste
// dispara os callbacks que o SDK dispararia e valida as transições de tela,
// incluindo o caminho de ativação diferida (RPC falhou/status pendente →
// verifySubscription) que protege contra o retry gerar 2ª assinatura.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlanCheckoutModal from "./PlanCheckoutModal";
import type { MpCardFormConfig, MpCardFormData } from "./lib/mpSdk";
import { createCardForm, loadMpSdk } from "./lib/mpSdk";
import { fetchPlanPublicKey, subscribeWithCard, verifySubscription } from "./lib/realdata";

vi.mock("./lib/mpSdk", () => ({
  loadMpSdk: vi.fn(),
  createCardForm: vi.fn(),
}));
vi.mock("./lib/realdata", () => ({
  fetchPlanPublicKey: vi.fn(),
  subscribeWithCard: vi.fn(),
  verifySubscription: vi.fn(),
}));

const mockedLoad = vi.mocked(loadMpSdk);
const mockedCreate = vi.mocked(createCardForm);
const mockedKey = vi.mocked(fetchPlanPublicKey);
const mockedSubscribe = vi.mocked(subscribeWithCard);
const mockedVerify = vi.mocked(verifySubscription);

let capturedConfig: MpCardFormConfig | null;
let cardFormData: { token?: string; cardholderEmail?: string };
let fakeForm: {
  getCardFormData: Mock<() => MpCardFormData>;
  destroy: Mock<() => void>;
};

const renderModal = () => {
  const onHosted = vi.fn(async () => null as string | null);
  const onVerified = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <PlanCheckoutModal
      plan="basico"
      restaurantId="uuid-loja"
      onHosted={onHosted}
      onVerified={onVerified}
      onClose={onClose}
    />,
  );
  return { onHosted, onVerified, onClose, ...view };
};

// Espera o SDK "montar" o form e dispara o callback de mount (o que o SDK
// real faria ao injetar os iframes).
const mountForm = async () => {
  await waitFor(() => expect(capturedConfig).not.toBeNull());
  await act(async () => {
    await capturedConfig?.callbacks.onFormMounted?.();
  });
};

const submit = async () => {
  await act(async () => {
    await capturedConfig?.callbacks.onSubmit?.({});
  });
};

const submitButton = () => screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" });

beforeEach(() => {
  vi.clearAllMocks();
  capturedConfig = null;
  cardFormData = { token: "tok-1", cardholderEmail: "dono@exemplo.com" };
  fakeForm = {
    getCardFormData: vi.fn((): MpCardFormData => ({ ...cardFormData })),
    destroy: vi.fn((): void => {}),
  };
  mockedLoad.mockResolvedValue(undefined);
  mockedKey.mockResolvedValue({ publicKey: "TEST-fake", error: null });
  mockedCreate.mockImplementation((_publicKey, config) => {
    capturedConfig = config;
    return fakeForm;
  });
  mockedSubscribe.mockResolvedValue({ activated: true, error: null });
  mockedVerify.mockResolvedValue({ outcome: "erro", message: "verify não usado" });
});

describe("PlanCheckoutModal", () => {
  it("monta o formulário e habilita o Assinar", async () => {
    renderModal();
    await mountForm();
    expect(mockedKey).toHaveBeenCalledTimes(1);
    expect(mockedLoad).toHaveBeenCalledTimes(1);
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(submitButton()).toBeEnabled();
  });

  it("rejeita submit sem token e não chama a rede", async () => {
    renderModal();
    await mountForm();
    cardFormData = {};
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler os dados do cartão/i);
    expect(mockedSubscribe).not.toHaveBeenCalled();
    expect(submitButton()).toBeEnabled();
  });

  it("sucesso no cartão religa e mostra a tela de sucesso", async () => {
    const { onVerified, onClose } = renderModal();
    await mountForm();
    await submit();
    expect(mockedSubscribe).toHaveBeenCalledWith({
      restaurantId: "uuid-loja",
      plan: "basico",
      cardTokenId: "tok-1",
      holderEmail: "dono@exemplo.com",
    });
    expect(mockedVerify).not.toHaveBeenCalled();
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/assinatura ativa/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("recusa mostra alerta e libera nova tentativa", async () => {
    renderModal();
    await mountForm();
    mockedSubscribe.mockResolvedValueOnce({
      activated: false,
      error: "O Mercado Pago recusou o pagamento.",
    });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent("O Mercado Pago recusou o pagamento.");
    expect(submitButton()).toBeEnabled();

    await submit();
    expect(mockedSubscribe).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/assinatura ativa/i)).toBeInTheDocument();
  });

  it("ativação diferida cai no verify e mostra sucesso quando ativo", async () => {
    const { onVerified } = renderModal();
    await mountForm();
    mockedSubscribe.mockResolvedValue({ activated: false, error: null });
    mockedVerify.mockResolvedValue({ outcome: "ativo", message: "assinatura ativa" });
    await submit();
    expect(mockedVerify).toHaveBeenCalledTimes(1);
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/assinatura ativa/i)).toBeInTheDocument();
  });

  it("status pendente mostra processamento, não sucesso", async () => {
    const { onVerified } = renderModal();
    await mountForm();
    mockedSubscribe.mockResolvedValue({ activated: false, error: null });
    mockedVerify.mockResolvedValue({
      outcome: "pendente",
      message: "Pagamento em processamento. A ativação pode levar alguns minutos.",
    });
    await submit();
    expect(screen.getByText(/pagamento em processamento/i)).toBeInTheDocument();
    expect(screen.queryByText(/assinatura ativa/i)).toBeNull();
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("aba Pix ou boleto usa o checkout hospedado", async () => {
    const { onHosted } = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "Pix ou boleto" }));
    await userEvent.click(screen.getByRole("button", { name: "Continuar para o Mercado Pago" }));
    await waitFor(() => expect(onHosted).toHaveBeenCalledWith("basico"));
  });

  it("falha do SDK oferece o fallback hospedado", async () => {
    mockedLoad.mockRejectedValue(new Error("mp_sdk_load_failed"));
    const { onHosted } = renderModal();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível carregar o formulário/i);
    await userEvent.click(screen.getByRole("button", { name: "Pagar no Mercado Pago" }));
    expect(onHosted).toHaveBeenCalledWith("basico");
  });

  it("X fecha o modal e o unmount destrói o formulário", async () => {
    const { onClose, unmount } = renderModal();
    await mountForm();
    await userEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(fakeForm.destroy).toHaveBeenCalledTimes(1);
  });

  // Auditoria 2026-10-29 (item D-10 / LGPD): o ponto de coleta de CPF e
  // dados de cartão precisa declarar finalidade e acesso rápido aos
  // documentos legais.
  it("mostra o aviso de privacidade com links para Termos e Privacidade", async () => {
    renderModal();
    await mountForm();
    expect(screen.getByText(/processados pelo Mercado Pago/i)).toBeInTheDocument();
    const termos = screen.getByRole("link", { name: "Termos de Uso" });
    expect(termos).toHaveAttribute("href", "/termos");
    const privacidade = screen.getByRole("link", { name: "Política de Privacidade" });
    expect(privacidade).toHaveAttribute("href", "/privacidade");
  });
});
