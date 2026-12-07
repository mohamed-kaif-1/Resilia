import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Brand } from '../Brand';
import { APP_ROUTES, routeHref, type AppRouteId } from '../../state/router';

export interface HeaderScenarioOption {
  readonly id: string;
  readonly label: string;
  readonly group: 'Golden Cases' | 'Paired Benchmark Suite';
}

export interface AppShellProps {
  readonly currentRoute: AppRouteId;
  readonly onNavigate: (routeId: AppRouteId) => void;
  readonly scenarios: readonly HeaderScenarioOption[];
  readonly selectedScenarioId: string;
  readonly onSelectScenario: (scenarioId: string) => void;
  readonly onReset: () => void;
  readonly sourceLabel: string;
  readonly asOfHour: number;
  readonly horizonHours: number;
  readonly dispatchCutoffHour: number;
  readonly statusAnnouncement: string;
  readonly children: ReactNode;
}

function NavIcon({ routeId }: { readonly routeId: AppRouteId }) {
  const commonProps = {
    width: 17,
    height: 17,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className: 'nav-icon',
  };

  switch (routeId) {
    case 'overview':
      return (
        <svg {...commonProps}>
          <path d="M3 9.5L10 3.5l7 6v7a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1v-7z" />
        </svg>
      );
    case 'forecasts':
      return (
        <svg {...commonProps}>
          <path d="M3 16.5h14" />
          <path d="M4.5 13l4-4 3 2.5 4.5-5.5" />
        </svg>
      );
    case 'inventory':
      return (
        <svg {...commonProps}>
          <rect x="3.5" y="4.5" width="13" height="12" rx="1.5" />
          <path d="M3.5 8.5h13M8 8.5v8" />
        </svg>
      );
    case 'verification':
      return (
        <svg {...commonProps}>
          <circle cx="10" cy="10" r="6.5" />
          <path d="M7.2 10.2l2 2 3.8-4.2" />
        </svg>
      );
    case 'transfers':
      return (
        <svg {...commonProps}>
          <path d="M4 7h11.5M12.5 4l3 3-3 3" />
          <path d="M16 13H4.5M7.5 10l-3 3 3 3" />
        </svg>
      );
    case 'procurement':
      return (
        <svg {...commonProps}>
          <path d="M3 5.5h2.2l1.8 7.5h8.2l1.6-5.2H6.5" />
          <circle cx="8" cy="16" r="1.2" />
          <circle cx="14" cy="16" r="1.2" />
        </svg>
      );
    case 'comparison':
      return (
        <svg {...commonProps}>
          <path d="M3.5 16.5h13" />
          <rect x="5" y="10" width="2.5" height="6.5" />
          <rect x="9" y="6" width="2.5" height="10.5" />
          <rect x="13" y="8" width="2.5" height="8.5" />
        </svg>
      );
  }
}

export function AppShell({
  currentRoute,
  onNavigate,
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  onReset,
  sourceLabel,
  asOfHour,
  horizonHours,
  dispatchCutoffHour,
  statusAnnouncement,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [simInfoOpen, setSimInfoOpen] = useState(false);
  const simPopoverId = useId();
  const simContainerRef = useRef<HTMLDivElement>(null);
  const simToggleRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const mainWorkspaceRef = useRef<HTMLElement>(null);

  const goldenOptions = scenarios.filter((item) => item.group === 'Golden Cases');
  const benchmarkOptions = scenarios.filter((item) => item.group === 'Paired Benchmark Suite');

  useEffect(() => {
    if (!simInfoOpen) {
      return;
    }
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (simContainerRef.current && !simContainerRef.current.contains(event.target as Node)) {
        setSimInfoOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSimInfoOpen(false);
        requestAnimationFrame(() => {
          simToggleRef.current?.focus();
        });
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [simInfoOpen]);

  const closeDrawerToMenu = () => {
    setDrawerOpen(false);
    requestAnimationFrame(() => {
      menuButtonRef.current?.focus();
    });
  };

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const desktopQuery = window.matchMedia('(min-width: 961px)');
    const onViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setDrawerOpen(false);
      }
    };
    desktopQuery.addEventListener('change', onViewportChange);
    drawerCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        requestAnimationFrame(() => {
          menuButtonRef.current?.focus();
        });
        return;
      }
      if (event.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !drawerRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !drawerRef.current.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      desktopQuery.removeEventListener('change', onViewportChange);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  const handleNavClick = (routeId: AppRouteId, fromDrawer = false) => {
    onNavigate(routeId);
    setDrawerOpen(false);
    if (fromDrawer) {
      requestAnimationFrame(() => {
        mainWorkspaceRef.current?.focus();
      });
    }
  };

  const renderNavLinks = (idPrefix: string, fromDrawer = false) => (
    <ul className="nav-list">
      {APP_ROUTES.map((item) => {
        const isCurrent = item.id === currentRoute;
        return (
          <li key={`${idPrefix}-${item.id}`}>
            <a
              href={routeHref(item.id)}
              className={`nav-link${isCurrent ? ' nav-link-active' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              data-testid={`${idPrefix}-${item.id}`}
              onClick={(event) => {
                if (
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey &&
                  event.button === 0
                ) {
                  event.preventDefault();
                  handleNavClick(item.id, fromDrawer);
                }
              }}
            >
              <NavIcon routeId={item.id} />
              <span>{item.label}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="app-frame">
      <a href="#main-workspace" className="skip-link" inert={drawerOpen}>
        Skip to main content
      </a>

      <header className="top-bar" inert={drawerOpen}>
        <div className="top-bar-left">
          <button
            ref={menuButtonRef}
            type="button"
            className="mobile-menu-btn"
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            data-testid="mobile-menu-button"
            onClick={() => setDrawerOpen((prev) => !prev)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 5h14M3 10h14M3 15h14" />
            </svg>
            <span className="mobile-menu-label">Menu</span>
          </button>

          <Brand
            variant="responsive"
            href={routeHref('overview')}
            onClick={(event) => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                event.preventDefault();
                handleNavClick('overview');
              }
            }}
          />
        </div>

        <div className="top-bar-controls">
          <div className="header-field">
            <label htmlFor="scenario-select" className="header-field-label">
              Scenario
            </label>
            <select
              id="scenario-select"
              data-testid="scenario-select"
              className="header-select"
              value={selectedScenarioId}
              onChange={(event) => onSelectScenario(event.target.value)}
            >
              <optgroup label="Verify Before Transfer — Golden Cases">
                {goldenOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Paired Benchmark Suite">
                {benchmarkOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <button
            type="button"
            className="btn btn-subtle"
            data-testid="reset-button"
            onClick={onReset}
          >
            Reset
          </button>

          <div className="sim-disclosure" ref={simContainerRef}>
            <button
              ref={simToggleRef}
              type="button"
              className="sim-pill"
              aria-expanded={simInfoOpen}
              aria-controls={simPopoverId}
              data-testid="simulation-info-toggle"
              onClick={() => setSimInfoOpen((prev) => !prev)}
            >
              <span className="sim-dot" aria-hidden="true" />
              <span>Simulation</span>
            </button>

            {simInfoOpen && (
              <div
                id={simPopoverId}
                role="note"
                aria-label="Simulation notice"
                className="sim-popover"
                data-testid="simulation-info-panel"
              >
                <p className="sim-popover-title">Simulated decision support</p>
                <p className="sim-popover-body">
                  All facility stock counts, forecasts, transfer proposals, and replenishment orders
                  are synthetic ({sourceLabel}). No live clinical, warehouse, or purchasing systems
                  are connected.
                </p>
                <p className="sim-popover-meta tabular-nums">
                  Origin h0 · Decision h{asOfHour} · Horizon {horizonHours}h · Dispatch cutoff h
                  {dispatchCutoffHour}
                </p>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="workspace-body">
        <aside className="sidebar-desktop" aria-label="Primary navigation" inert={drawerOpen}>
          <nav aria-label="Pages">{renderNavLinks('nav')}</nav>
          <div className="sidebar-footer tabular-nums">
            <p className="sidebar-meta-line">
              Origin h0 · Decision h{asOfHour} ({horizonHours}h)
            </p>
            <p className="sidebar-meta-line">Dispatch cutoff h{dispatchCutoffHour}</p>
          </div>
        </aside>

        {drawerOpen && (
          <div className="drawer-backdrop" onClick={closeDrawerToMenu}>
            <div
              ref={drawerRef}
              id="mobile-nav-drawer"
              className="mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Site navigation"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mobile-drawer-head">
                <Brand variant="horizontal" />
                <button
                  ref={drawerCloseRef}
                  type="button"
                  className="btn btn-subtle"
                  aria-label="Close navigation menu"
                  data-testid="mobile-drawer-close"
                  onClick={closeDrawerToMenu}
                >
                  Close
                </button>
              </div>
              <nav aria-label="Mobile pages">{renderNavLinks('mobile-nav', true)}</nav>
              <div className="sidebar-footer tabular-nums">
                <p className="sidebar-meta-line">
                  Origin h0 · Decision h{asOfHour} ({horizonHours}h)
                </p>
                <p className="sidebar-meta-line">Dispatch cutoff h{dispatchCutoffHour}</p>
              </div>
            </div>
          </div>
        )}

        <main
          ref={mainWorkspaceRef}
          id="main-workspace"
          className="main-content"
          tabIndex={-1}
          inert={drawerOpen}
        >
          <div className="sr-only" role="status" aria-live="polite" data-testid="status-announcement">
            {statusAnnouncement}
          </div>
          <div className="page-container">{children}</div>
        </main>
      </div>
    </div>
  );
}
