import { useTheme } from '@/providers';

export interface BrandLogoProps {
  /** 'mark' = icon only (compact spaces like the App Shell rail). 'full' =
   * mark + wordmark + tagline (Login, Reports header, Print/Invoice
   * header). Defaults to 'full'. */
  variant?: 'mark' | 'full';
  className?: string;
}

/**
 * The ONE reusable logo component every surface renders through — Login,
 * App Shell, Dashboard, Reports, Client pages, Invoice print view, and any
 * future print/export view (founder decision 2026-08-09: "Create/use one
 * reusable branding component and apply it consistently... do not
 * duplicate logo implementation page-by-page"). Never redraws the mark —
 * only ever references the canonical files in `brand/README.md` via
 * `apps/web/public/brand/`, switching light/dark automatically with the
 * resolved theme (falling back to the light variant for print, since a
 * printed page is always a light background regardless of the app's
 * on-screen theme).
 */
export function BrandLogo({ variant = 'full', className }: BrandLogoProps) {
  const { resolvedTheme } = useTheme();

  if (variant === 'mark') {
    return (
      <img
        src="/brand/icon.svg"
        alt="Nimikh"
        className={className}
        // The icon mark itself has no light/dark variant — its badge fill
        // is designed to sit on either background (see brand/README.md).
      />
    );
  }

  const src = resolvedTheme === 'dark' ? '/brand/logo-dark.svg' : '/brand/logo-light.svg';
  return <img src={src} alt="Nimikh — Founder Financial OS" className={className} />;
}
