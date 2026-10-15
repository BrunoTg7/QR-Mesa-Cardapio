import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Heading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="page-title mt-2">{title}</h1>
        <p className="mt-2 text-[13px] text-[#8c968e]">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  detail,
  icon: Icon,
  tone = "green",
}: {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone?: "green" | "orange" | "blue";
}) {
  const color = {
    green: "bg-[#ebf5e5] text-[#50804b]",
    orange: "bg-[#fff1e6] text-[#da8245]",
    blue: "bg-[#e8f1fa] text-[#5a84b2]",
  }[tone];
  return (
    <div className="rounded-2xl border border-[#e8ece5] bg-white p-5">
      <div className="mb-5 flex items-start justify-between">
        <span className="text-[12px] font-medium text-[#869087]">{label}</span>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${color}`}>
          <Icon size={18} />
        </span>
      </div>
      <p className="text-[27px] font-bold tracking-[-0.05em] text-[#26382d]">{value}</p>
      <p className="mt-1.5 text-[11px] text-[#9ca69d]">{detail}</p>
    </div>
  );
}
