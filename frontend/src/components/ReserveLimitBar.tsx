import { useTranslation } from "react-i18next";

interface Props {
  /** What the Reserve's wallet holds now, in rupees. */
  balance: number;
  /** Its fixed credit limit, in rupees; 0 means none is set. */
  creditLimit: number;
  className?: string;
}

/** A Reserve's bar: its current amount against its max limit. */
export default function ReserveLimitBar({ balance, creditLimit, className = "" }: Props) {
  const { t } = useTranslation();
  const hasLimit = creditLimit > 0;
  // The wallet may hold more than the limit, so the fill stops at 100%.
  const percent = hasLimit ? Math.max(0, Math.min(100, Math.round((balance / creditLimit) * 100))) : 0;
  const tone = percent > 60 ? "bg-brand-500" : percent > 30 ? "bg-warning-500" : "bg-error-500";
  const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <p className="text-theme-2xs uppercase tracking-wider text-fg-muted">
          {t("groupCard.currentVsLimit", "Current amount / max limit")}
        </p>
        <p className="text-theme-2xs font-mono text-fg-muted text-right" translate="no">
          {money(balance)} / {hasLimit ? money(creditLimit) : t("groupCard.noLimit", "No limit set")}
        </p>
      </div>
      <div className="w-full h-[3px] bg-line rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ${tone}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
