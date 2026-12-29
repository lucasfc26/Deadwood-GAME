import { formatNumber } from '../../i18n';
import { Icon, useCountUp } from '../kit';

export function Total({ icon, value, label }: { icon: string; value: number; label: string }) {
  const n = useCountUp(value);
  return <span className="total"><Icon name={icon} /><b>+{formatNumber(n)}</b><small>{label}</small></span>;
}
