import type { MouseEvent } from 'react';

export interface BrandProps {
  /** 'responsive' shows the horizontal lockup above 480px and symbol-only mark on compact screens. */
  readonly variant?: 'horizontal' | 'mark' | 'responsive';
  readonly href?: string;
  readonly onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * Shared RESILIA brand component keeping proportions, dimensions,
 * accessible names, and responsive symbol fallback consistent.
 */
export function Brand({ variant = 'responsive', href, onClick }: BrandProps) {
  const isLinked = href !== undefined;
  const imgAlt = isLinked ? '' : 'RESILIA';
  const imgAriaHidden = isLinked ? true : undefined;

  const media =
    variant === 'mark' ? (
      <img
        src="/brand/resilia-mark.png"
        alt={imgAlt}
        aria-hidden={imgAriaHidden}
        className="brand-img brand-img-mark"
        width={32}
        height={32}
        decoding="async"
      />
    ) : variant === 'horizontal' ? (
      <img
        src="/brand/resilia-logo-horizontal.png"
        alt={imgAlt}
        aria-hidden={imgAriaHidden}
        className="brand-img brand-img-horizontal"
        width={140}
        height={32}
        decoding="async"
      />
    ) : (
      <picture className="brand-picture">
        <source media="(max-width: 480px)" srcSet="/brand/resilia-mark.png" />
        <img
          src="/brand/resilia-logo-horizontal.png"
          alt={imgAlt}
          aria-hidden={imgAriaHidden}
          className="brand-img"
          width={140}
          height={32}
          decoding="async"
        />
      </picture>
    );

  if (isLinked) {
    return (
      <a
        href={href}
        className="brand-link"
        aria-label="RESILIA home"
        data-testid="brand-home-link"
        onClick={onClick}
      >
        {media}
      </a>
    );
  }

  return <span className="brand-static">{media}</span>;
}
