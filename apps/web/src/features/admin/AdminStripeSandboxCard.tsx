import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminErrorText, adminRpc } from './admin-api';
import { Card, ConfirmDialog, ErrorNote, Pill } from './AdminPrimitives';
import { rootedDemoBusinessId } from './AdminRootedDemoCard';

type StripeSandbox = { enabled: boolean; eligible: boolean };

export function AdminStripeSandboxCard({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['admin', 'stripe-sandbox', businessId];
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const eligible = businessId === rootedDemoBusinessId;
  const setting = useQuery({
    queryKey,
    enabled: eligible,
    queryFn: () => adminRpc<StripeSandbox>('mova_admin_stripe_sandbox', { p_business_id: businessId }),
  });

  async function save(reason?: string) {
    if (!setting.data?.eligible) return;
    setBusy(true);
    setError(undefined);
    try {
      const updated = await adminRpc<StripeSandbox>('mova_admin_set_stripe_sandbox', {
        p_business_id: businessId, p_enabled: !setting.data.enabled, p_reason: reason,
      });
      queryClient.setQueryData(queryKey, updated);
      setConfirm(false);
    } catch (cause) {
      setError(adminErrorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const enabled = setting.data?.enabled === true;
  const label = enabled ? 'Turn sandbox off' : 'Turn sandbox on';
  return <Card title="Stripe sandbox" aside={<Pill tone={enabled ? 'ok' : 'off'}>{eligible && !setting.data ? 'Unavailable' : enabled ? 'On' : 'Off'}</Pill>}>
    <p className="muted">{eligible ? 'Rooted Beauty can accept test payments only.' : 'Only Rooted Beauty can use Stripe sandbox.'}</p>
    {setting.data?.eligible && <button type="button" className="btn sm" onClick={() => setConfirm(true)}>{label}</button>}
    <ErrorNote message={setting.isError ? adminErrorText(setting.error) : null} />
    <ConfirmDialog open={confirm} title={label} confirmLabel={label} reasonRequired busy={busy} error={error ?? null}
      body={enabled ? 'Rooted Beauty will stop accepting new test payments.' : 'Rooted Beauty can use Stripe test cards once its sandbox account is connected.'}
      onCancel={() => { setConfirm(false); setError(undefined); }} onConfirm={(reason) => void save(reason)} />
  </Card>;
}
