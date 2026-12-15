import { CheckCircle2, Clock, AlertCircle, XCircle, MinusCircle } from 'lucide-react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

interface StatusTextProps {
  label: string;
  tone?: StatusTone;
}

const TONE_MAP: Record<StatusTone, { text: string; Icon: typeof CheckCircle2 }> = {
  success: { text: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  warning: { text: 'text-amber-700 dark:text-amber-400', Icon: Clock },
  danger: { text: 'text-red-700 dark:text-red-400', Icon: XCircle },
  info: { text: 'text-erp-accent-text', Icon: AlertCircle },
  neutral: { text: 'text-erp-muted', Icon: MinusCircle },
};

export function StatusText({ label, tone = 'neutral' }: StatusTextProps) {
  const { text, Icon } = TONE_MAP[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${text}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
