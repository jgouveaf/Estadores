"use client";

export function badgeProxyUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("https://firebasestorage.googleapis.com/") || url.startsWith("https://copafacil-storage.b-cdn.net/")) {
    return `/api/badge?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export function ClubBadge({
  url,
  name,
  size = 24,
}: {
  url: string | null;
  name: string;
  size?: number;
}) {
  const src = badgeProxyUrl(url);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="object-contain shrink-0"
        loading="lazy"
      />
    );
  }
  return (
    <span
      style={{
        width: size,
        height: size,
        background: "var(--surface-muted)",
        color: "var(--gold)",
        borderColor: "var(--border)",
      }}
      className="rounded-sm border grid place-items-center text-[9px] font-extrabold shrink-0"
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}
