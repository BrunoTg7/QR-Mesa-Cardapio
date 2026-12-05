import { ChefHat, QrCode, Users } from "lucide-react";
import { ArrowRight } from "lucide-react";

const steps = [
  {
    icon: QrCode,
    number: "01",
    title: "Aponte e descubra",
    body: "Um QR Code por mesa abre seu cardápio no celular. Sem instalar nada, sem cadastro demorado.",
  },
  {
    icon: ChefHat,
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
];

export default function FeatureSteps() {
  return (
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
        {steps.map((step) => (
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
  );
}