import type { Page } from '../types';

const base = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="2" width="12" height="12" rx="3.2" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="8" cy="8" r="2.6" stroke="currentColor" strokeWidth="1.6" />
        <path d="M8 2v2.1M8 11.9V14M2 8h2.1M11.9 8H14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function PageIcon({ page }: { page: Page }) {
  switch (page) {
    case 'sessions':
      return (
        <svg {...base}>
          <path d="M3 4h10M3 8h7M3 12h10" />
          <circle cx="12.5" cy="8" r="1.25" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'tasks':
      return (
        <svg {...base}>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
          <path d="M5.5 8.1l1.8 1.8 3.4-3.6" />
        </svg>
      );
    case 'overview':
      return (
        <svg {...base}>
          <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
          <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
          <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
          <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
        </svg>
      );
    case 'timeline':
      return (
        <svg {...base}>
          <path d="M2.5 4.5h6M5.5 8h8M3.5 11.5h7" />
        </svg>
      );
    case 'reqresp':
      return (
        <svg {...base}>
          <path d="M3 5.5h9.5m0 0L10 3m2.5 2.5L10 8" />
          <path d="M13 10.5H3.5m0 0L6 8m-2.5 2.5L6 13" />
        </svg>
      );
    case 'differential':
      return (
        <svg {...base}>
          <path d="M8 3v4M6 5h4M6 11h4" />
        </svg>
      );
    case 'diagnostics':
      return (
        <svg {...base}>
          <circle cx="4" cy="4.5" r="1.75" />
          <circle cx="12" cy="4.5" r="1.75" />
          <circle cx="8" cy="12" r="1.75" />
          <path d="M5.6 5.2L7.2 10.3M10.4 5.2L8.8 10.3" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...base}>
          <path d="M2.5 5h11M2.5 11h11" />
          <circle cx="6" cy="5" r="1.7" fill="var(--surface)" />
          <circle cx="10.5" cy="11" r="1.7" fill="var(--surface)" />
        </svg>
      );
  }
}

export function EventIcon({ kind, role }: { kind: string; role?: string }) {
  if (kind === 'tool_call') {
    return (
      <svg {...base} width={14} height={14}>
        <path d="M5.5 4.5L2.5 8l3 3.5M10.5 4.5l3 3.5-3 3.5" />
      </svg>
    );
  }
  if (kind === 'tool_result') {
    return (
      <svg {...base} width={14} height={14}>
        <path d="M3.5 8.2l2.8 2.8 6.2-6.2" />
      </svg>
    );
  }
  if (kind === 'reasoning') {
    return (
      <svg {...base} width={14} height={14}>
        <circle cx="8" cy="8" r="5" strokeDasharray="2.2 2" />
        <circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (role === 'user') {
    return (
      <svg {...base} width={14} height={14}>
        <path d="M3 8h9.5m0 0L9.2 4.7M12.5 8l-3.3 3.3" />
      </svg>
    );
  }
  if (kind === 'message') {
    return (
      <svg {...base} width={14} height={14}>
        <path d="M3 4.5h10v6.5H6.5L3 13V4.5z" />
      </svg>
    );
  }
  return (
    <svg {...base} width={14} height={14}>
      <circle cx="8" cy="8" r="2.2" />
    </svg>
  );
}

export function MenuIcon() {
  return (
    <svg {...base}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg {...base} width={15} height={15}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.4 10.4L13.5 13.5" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg {...base} width={15} height={15}>
      <path d="M13 8a5 5 0 1 1-1.35-3.42M13 3.2v2.4h-2.4" />
    </svg>
  );
}

export function SunIcon() {
  return (
    <svg {...base} width={15} height={15}>
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 2v1.3M8 12.7V14M2 8h1.3M12.7 8H14M3.75 3.75l.9.9M11.35 11.35l.9.9M12.25 3.75l-.9.9M4.65 11.35l-.9.9" />
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg {...base} width={15} height={15}>
      <path d="M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4a5.2 5.2 0 1 0 6.4 6.4z" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg {...base} width={15} height={15}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function ChevronIcon({ open }: { open?: boolean }) {
  return (
    <svg {...base} width={14} height={14} className={open ? 'chevron open' : 'chevron'}>
      <path d="M6 4.2L10 8l-4 3.8" />
    </svg>
  );
}
