import { useCallback, useEffect, useState } from 'react';

export type AppRouteId =
  | 'overview'
  | 'forecasts'
  | 'inventory'
  | 'verification'
  | 'transfers'
  | 'procurement'
  | 'comparison';

export interface RouteDefinition {
  readonly id: AppRouteId;
  readonly path: string;
  readonly label: string;
  readonly pageTitle: string;
}

export const APP_ROUTES: readonly RouteDefinition[] = [
  { id: 'overview', path: '/overview', label: 'Overview', pageTitle: 'Overview' },
  { id: 'forecasts', path: '/forecasts', label: 'Forecasts', pageTitle: 'Stock forecast' },
  { id: 'inventory', path: '/inventory', label: 'Inventory', pageTitle: 'Medicine inventory' },
  { id: 'verification', path: '/verification', label: 'Verification', pageTitle: 'Stock verification' },
  { id: 'transfers', path: '/transfers', label: 'Transfers', pageTitle: 'Transfer proposals' },
  { id: 'procurement', path: '/procurement', label: 'Procurement', pageTitle: 'Procurement planning' },
  { id: 'comparison', path: '/comparison', label: 'Policy Comparison', pageTitle: 'Policy comparison' },
] as const;

const ROUTE_ALIASES: Readonly<Record<string, AppRouteId>> = {
  '': 'overview',
  '/': 'overview',
  '/overview': 'overview',
  '/forecasts': 'forecasts',
  '/forecast': 'forecasts',
  '/inventory': 'inventory',
  '/verification': 'verification',
  '/transfers': 'transfers',
  '/procurement': 'procurement',
  '/comparison': 'comparison',
  '/policy-comparison': 'comparison',
};

export function getRouteDefinition(routeId: AppRouteId): RouteDefinition {
  return APP_ROUTES.find((route) => route.id === routeId) ?? APP_ROUTES[0]!;
}

export function routeHref(routeId: AppRouteId): string {
  const match = getRouteDefinition(routeId);
  return `#${match.path}`;
}

export function resolveRouteFromStrings(hash: string, pathname: string): AppRouteId {
  const normalizedHash = hash.replace(/^#/, '').split('?')[0] ?? '';
  if (normalizedHash.length > 0) {
    const withLeadingSlash = normalizedHash.startsWith('/') ? normalizedHash : `/${normalizedHash}`;
    const cleaned = withLeadingSlash.replace(/\/+$/, '').toLowerCase() || '/';
    return Object.hasOwn(ROUTE_ALIASES, cleaned) ? ROUTE_ALIASES[cleaned]! : 'overview';
  }

  const cleanedPath = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return Object.hasOwn(ROUTE_ALIASES, cleanedPath) ? ROUTE_ALIASES[cleanedPath]! : 'overview';
}

export function getCurrentRoute(): AppRouteId {
  if (typeof window === 'undefined') {
    return 'overview';
  }
  return resolveRouteFromStrings(window.location.hash, window.location.pathname);
}

export function useAppRoute(): readonly [AppRouteId, (routeId: AppRouteId) => void] {
  const [route, setRoute] = useState<AppRouteId>(() => getCurrentRoute());

  useEffect(() => {
    const syncRoute = () => {
      setRoute(getCurrentRoute());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const navigate = useCallback((nextRoute: AppRouteId) => {
    const targetHash = routeHref(nextRoute);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      setRoute(nextRoute);
    }
  }, []);

  return [route, navigate] as const;
}
