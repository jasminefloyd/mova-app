import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';
import { TextField } from '../../components';

export type StylistName = { firstName: string; lastName: string };
export const emptyStylistName: StylistName = { firstName: '', lastName: '' };

export async function loadStylistName(client: SupabaseClient, user: User): Promise<StylistName> {
  const { data, error } = await client.from('mova_account_names').select('first_name,last_name').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  const metadataName = (key: 'first_name' | 'last_name'): string => {
    const value: unknown = user.user_metadata?.[key];
    return typeof value === 'string' ? value.trim().slice(0, 80) : '';
  };
  return { firstName: data?.first_name ?? metadataName('first_name'), lastName: data?.last_name ?? metadataName('last_name') };
}

export function stylistNamePayload(name: StylistName) {
  return { p_first_name: name.firstName.trim(), p_last_name: name.lastName.trim() };
}

export function StylistNameFields({ name, onChange }: { name: StylistName; onChange: (name: StylistName) => void }) {
  const { t } = useTranslation();
  return <>
    <TextField label={t('stylistAuth.signUp.firstName')} autoComplete="given-name" required maxLength={80} value={name.firstName}
      onChange={(event) => onChange({ ...name, firstName: event.currentTarget.value })} />
    <TextField label={t('stylistAuth.signUp.lastName')} autoComplete="family-name" required maxLength={80} value={name.lastName}
      onChange={(event) => onChange({ ...name, lastName: event.currentTarget.value })} />
    <p className="mova-field__hint">{t('settings.stylistNamesPrivate')}</p>
  </>;
}
