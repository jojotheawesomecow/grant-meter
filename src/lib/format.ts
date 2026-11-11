export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(value);
}

export function formatDecimal(value: number, digits = 2): string {
  return new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompact(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${formatNumber(bytes)} B`;
  if (bytes < 1024 * 1024) return `${formatDecimal(bytes / 1024, 1)} KB`;
  return `${formatDecimal(bytes / (1024 * 1024), 2)} MB`;
}

export function formatSpan(seconds: number): string {
  const span = Math.max(0, Math.round(seconds));
  const days = Math.floor(span / 86_400);
  const hours = Math.floor((span % 86_400) / 3600);
  const minutes = Math.floor((span % 3600) / 60);
  if (days >= 1) return hours > 0 ? `${days} days ${hours} hours` : `${formatNumber(days)} days`;
  if (hours >= 1) return minutes > 0 ? `${hours} hours ${minutes} minutes` : `${hours} hours`;
  return `${minutes} minutes`;
}

export function formatLondon(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(unixSeconds * 1000));
}
