import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminErrorText, adminRpc } from './admin-api';
import { Card, ErrorNote } from './AdminPrimitives';
import { formatDateTime } from './admin-format';

export const rootedDemoBusinessId = 'e2500000-0000-4000-8000-000000000001';

type DemoRefresh =
  | { status: 'never_refreshed' | 'demo_unavailable' }
  | { status: 'refreshed'; refreshed_at: string; appointments: number; requests: number; reviews: number; conversations: number };

export function AdminRootedDemoCard({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['admin', 'rooted-demo-refresh', businessId];
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const refreshState = useQuery({
    queryKey,
    queryFn: () => adminRpc<DemoRefresh>('mova_admin_rooted_demo_refresh', { p_artist_business_id: businessId }),
  });

  async function refresh() {
    setBusy(true);
    setNotice(undefined);
    setError(undefined);
    try {
      const result = await adminRpc<DemoRefresh>('mova_admin_rooted_demo_refresh', {
        p_artist_business_id: businessId,
        p_refresh: true,
      });
      if (result.status !== 'refreshed') {
        setError('Rooted Beauty is unavailable. Check that BID-1 is active and has one active owner.');
        return;
      }
      queryClient.setQueryData(queryKey, result);
      setNotice(`Refresh complete. Added ${result.appointments - result.requests} visits, ${result.requests} requests, ${result.reviews} reviews and ${result.conversations} conversations.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'stylist', businessId] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'stylist-recent', businessId] }),
      ]);
    } catch (cause) {
      setError(adminErrorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Demo data" aside={
      <button type="button" className="btn sm" disabled={busy} onClick={() => void refresh()}>
        {busy ? 'Refreshing…' : 'Refresh demo now'}
      </button>
    }>
      <p className="muted">Refreshes daily and adds missing demo activity while keeping existing bookings and profile content.</p>
      {refreshState.data?.status === 'refreshed'
        ? <p className="small">Last refreshed {formatDateTime(refreshState.data.refreshed_at)}</p>
        : refreshState.data?.status === 'never_refreshed' ? <p className="small">No refresh recorded yet.</p> : null}
      <ErrorNote message={error ?? (refreshState.isError ? adminErrorText(refreshState.error) : null)} />
      {notice && <p className="notice" role="status">{notice}</p>}
    </Card>
  );
}
