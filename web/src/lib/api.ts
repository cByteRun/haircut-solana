import { useEffect, useRef } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CasesView, SearchIndex, SearchToken, TokenCase, WalletExposure } from '@shared/types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(30_000);
  const response = await fetch(path, { headers: { accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? `Request failed (HTTP ${response.status}).`, response.status);
  }
  return await response.json() as T;
}

/** Wallet Exposure: the address goes in the request body, never in the URL. */
export async function checkWallet(address: string): Promise<WalletExposure> {
  const response = await fetch('/api/wallet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body as WalletExposure;
}

const refreshMs = 5 * 60_000;
const live = { meta: { refreshOnSnapshot: true }, staleTime: refreshMs, gcTime: 30 * 60_000, refetchInterval: refreshMs };
const pinned = { staleTime: 20 * 60_000, gcTime: 30 * 60_000 };
const retry = (failures: number, error: Error) => failures < 2 && (!(error instanceof ApiError) || error.status >= 500 || error.status === 429);

export const useCases = () => useQuery({ queryKey: ['cases'], ...live, retry, placeholderData: keepPreviousData, queryFn: ({ signal }) => get<CasesView>('/api/cases', signal) });

const searchRows = ({ tokens }: SearchIndex): SearchToken[] => tokens.mint.map((mint, index) => ({
  mint, pool: tokens.pool[index], symbol: tokens.symbol[index], name: tokens.name[index], trendingRank: tokens.trendingRank[index], verdict: tokens.verdict[index],
}));
export const useSearch = (enabled: boolean) => useQuery({ queryKey: ['search'], ...live, retry, enabled, select: searchRows, queryFn: ({ signal }) => get<SearchIndex>('/api/tokens', signal) });

export const useTokenCase = (mint: string | undefined, snapshot?: string) => useQuery({
  queryKey: ['case', mint, snapshot], ...(snapshot ? pinned : live), retry, enabled: !!mint,
  queryFn: ({ signal }) => get<TokenCase>(`/api/tokens/${mint}${snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : ''}`, signal),
});

/** When the home read reports a new snapshot, every unpinned read refreshes with it. */
export function useSnapshotSync(snapshotId: number | undefined) {
  const client = useQueryClient();
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (snapshotId == null) return;
    if (seen.current != null && seen.current !== snapshotId) {
      void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'cases' && query.meta?.refreshOnSnapshot === true });
    }
    seen.current = snapshotId;
  }, [client, snapshotId]);
}
