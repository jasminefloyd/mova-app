import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, Card, Chip, EmptyState, ErrorState, Icon, IconButton, ScreenHeader, TextField } from '../../components';
import { useArtistBusiness } from '../settings/useArtistBusiness';
import { operatorUrl } from '../../app/operator-url';
import { displayId, displayIdLabel } from '../../lib/display-ids';
import { callFunction } from '../scheduling/api';
import { CLIENT_EMAIL_MAX, CLIENT_NAME_MAX, CLIENT_PHONE_MAX, validateClientContact } from '../../../../../packages/domain/src/client-contact';
import { parseClientImportCsv, type ClientImportPreview } from '../../../../../packages/domain/src/client-import';

type Client={id:string;client_number:number;display_name:string;email:string|null;phone:string|null;preferred_locale:string;source:string;marketing_opted_out:boolean;last_visit_at:string|null;visit_count:number;last_service_name?:string|null};

const recentClientKey = (businessId: string) => `mova_recent_quick_add:${businessId}`;
export function ClientsDirectory() {
  const { t, i18n } = useTranslation();
  const { client, businessId, loading } = useArtistBusiness();
  const [rows, setRows] = useState<Client[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'new'>('all');
  const [error, setError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dataLoading, setDataLoading] = useState(true);
  const [addErrors, setAddErrors] = useState<Partial<Record<'name' | 'email' | 'phone', string>>>({});
  const [addError, setAddError] = useState(false);
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);
  const attempt = useRef<{ businessId: string; details: string; id: string } | null>(null);
  const navigate = useNavigate();

  const load = async () => {
    if (!client || !businessId) return;
    setDataLoading(true);
    const { data: { session } } = await client.auth.getSession();
    try {
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/client-crud`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}`, 'x-mova-artist-business-id': businessId },
        body: JSON.stringify({ action: 'list' }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error('CLIENT_LIST_FAILED');
      const clients = (payload.data ?? []) as Client[];
      const recentNumber = Number(sessionStorage.getItem(recentClientKey(businessId)));
      if (recentNumber > 0 && !clients.some((row) => row.client_number === recentNumber)) {
        const recent = await callFunction<Client>(client, businessId, 'client-crud', { action: 'get', client_number: recentNumber }).catch(() => null);
        if (recent) clients.unshift(recent);
      }
      const { data: appointments, error: visitsError } = await client.from('mova_appointments')
        .select('client_id,service_name_snapshot,starts_at').eq('artist_business_id', businessId).eq('status', 'completed')
        .order('starts_at', { ascending: false }).limit(500);
      const lastServiceByClient = new Map<string, string>();
      if (!visitsError) for (const appointment of appointments ?? []) {
        if (appointment.client_id && !lastServiceByClient.has(appointment.client_id)) lastServiceByClient.set(appointment.client_id, appointment.service_name_snapshot);
      }
      setRows(clients.map((row) => ({ ...row, last_service_name: lastServiceByClient.get(row.id) ?? null })));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setDataLoading(false);
    }
  };

  useEffect(() => { void load(); }, [client, businessId]);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!client || !businessId || addingRef.current) return;
    setAddError(false);
    const values = { display_name: name.trim(), email: email.trim(), phone: phone.trim() };
    const contact = validateClientContact(values.email, values.phone);
    const errors = {
      name: !values.display_name || values.display_name.length > CLIENT_NAME_MAX ? 'clients.addNameRequired' : '',
      email: contact.email ? 'scheduling.client.error.email' : '',
      phone: contact.phone ? 'scheduling.client.error.mobile' : contact.contact ? 'scheduling.client.error.contact' : '',
    };
    setAddErrors(errors);
    const firstInvalid = Object.entries(errors).find(([, error]) => error)?.[0];
    if (firstInvalid) {
      event.currentTarget.querySelector<HTMLInputElement>(`input[name="${firstInvalid}"]`)?.focus();
      return;
    }

    addingRef.current = true;
    setAdding(true);
    try {
      const details = JSON.stringify(values);
      if (attempt.current?.details !== details || attempt.current.businessId !== businessId) {
        attempt.current = { businessId, details, id: crypto.randomUUID() };
      }
      const created = await callFunction<{ id: string; client_number: number }>(client, businessId, 'client-crud', {
        action: 'create', creation_id: attempt.current.id, ...values,
      });
      if (created?.id !== attempt.current.id || !Number.isSafeInteger(created.client_number) || created.client_number < 1) {
        throw new Error('CLIENT_CREATE_FAILED');
      }
      attempt.current = null;
      sessionStorage.setItem(recentClientKey(businessId), String(created.client_number));
      navigate(operatorUrl(businessId, `clients/${displayId('CID', created.client_number)}`));
    } catch {
      setAddError(true);
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  };

  const searched = rows.filter((row) => !search.trim() || [row.display_name, row.email, row.phone].some((value) => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const due = (row: Client) => Boolean(row.last_visit_at && Date.now() - Date.parse(row.last_visit_at) >= 42 * 86_400_000);
  const filtered = searched.filter((row) => filter === 'all' || (filter === 'due' ? due(row) : row.visit_count === 0));
  const recentNumber = businessId && typeof window !== 'undefined' ? Number(sessionStorage.getItem(recentClientKey(businessId))) : 0;
  const recentIndex = filtered.findIndex((row) => row.client_number === recentNumber);
  if (recentIndex > 0) filtered.unshift(...filtered.splice(recentIndex, 1));
  const allCount = searched.length;
  const dueCount = searched.filter(due).length;
  const newCount = searched.filter((row) => row.visit_count === 0).length;

  if (loading || dataLoading) return <main className="mova-page mova-clients" aria-busy="true"><p role="status">{t('clients.loading')}</p></main>;
  if (error) return <main className="mova-page mova-clients"><ErrorState title={t('clients.error')} retryLabel={t('clients.retry')} onRetry={() => void load()} /></main>;

  return <main className="mova-page mova-clients">
    <header className="mova-clients__header">
      <h1>{t('clients.title')}</h1>
      <div className="mova-clients__actions">
        <Button variant="secondary" type="button" onClick={() => navigate(operatorUrl(businessId, 'clients/import'))}>{t('clients.import')}</Button>
        <IconButton label={t('clients.add')} icon="plus" disabled={adding} aria-expanded={addOpen} onClick={() => setAddOpen((open) => !open)} />
      </div>
    </header>
    <div className="mova-clients__search-wrap"><Icon name="search" size={20}/><TextField className="mova-clients__search" type="search" label={t('clients.search')} placeholder={t('clients.search')} aria-label={t('clients.search')} value={search} onChange={(event) => setSearch(event.currentTarget.value)} /></div>
    <div className="mova-clients__filters" role="group" aria-label={t('clients.filters')}>
      <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>{t('clients.filterAll', { count: allCount })}</Chip>
      <Chip selected={filter === 'due'} onClick={() => setFilter('due')}>{t('clients.filterDue', { count: dueCount })}</Chip>
      <Chip selected={filter === 'new'} onClick={() => setFilter('new')}>{t('clients.filterNew', { count: newCount })}</Chip>
    </div>
    {addOpen && <Card className="mova-clients__add"><form className="mova-form-stack" noValidate onSubmit={(event) => void add(event)}>
      <TextField label={t('clients.name')} name="name" autoComplete="name" required maxLength={CLIENT_NAME_MAX} disabled={adding} value={name} error={addErrors.name ? t(addErrors.name) : ''} onChange={(event) => { setName(event.currentTarget.value); setAddErrors((old) => ({ ...old, name: '' })); }} />
      <TextField label={t('clients.email')} name="email" type="email" autoComplete="email" maxLength={CLIENT_EMAIL_MAX} disabled={adding} value={email} error={addErrors.email ? t(addErrors.email) : ''} onChange={(event) => { setEmail(event.currentTarget.value); setAddErrors((old) => ({ ...old, email: '', ...(old.phone === 'scheduling.client.error.contact' ? { phone: '' } : {}) })); }} />
      <TextField label={t('clients.phone')} name="phone" type="tel" autoComplete="tel" maxLength={CLIENT_PHONE_MAX} disabled={adding} value={phone} error={addErrors.phone ? t(addErrors.phone) : ''} onChange={(event) => { setPhone(event.currentTarget.value); setAddErrors((old) => ({ ...old, phone: '' })); }} />
      {addError && <p className="mova-field__error" role="alert">{t('clients.addSaveError')}</p>}
      <Button type="submit" loading={adding}>{t('clients.save')}</Button>
    </form></Card>}
    {!filtered.length ? <EmptyState title={t('clients.empty')} /> : <Card className="mova-clients__list">
      <ul>{filtered.map((row) => <li key={row.id}>
        <Link to={operatorUrl(businessId, `clients/${displayId('CID',row.client_number)}`)} className={`mova-client-row${row.marketing_opted_out ? ' mova-client-row--opted-out' : ''}`}>
          <Avatar label={row.display_name} initials={row.display_name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()} size={56} />
          <span className="mova-client-row__copy"><strong>{row.display_name}</strong><small>{displayIdLabel('CID',row.client_number)} · {row.last_service_name ?? (row.visit_count ? `${row.visit_count} ${t('clients.visits')}` : t('clients.noVisits'))}{row.last_visit_at ? ` · ${new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' }).format(new Date(row.last_visit_at))}` : ''}{row.marketing_opted_out ? ` · ${t('clients.optedOut')}` : ''}</small></span>
          {row.client_number === recentNumber ? <span className="mova-client-row__badge mova-client-row__badge--new">{t('clients.justAdded')}</span> : due(row) ? <span className="mova-client-row__badge">{t('clients.rebookDue')}</span> : row.visit_count === 0 ? <span className="mova-client-row__badge mova-client-row__badge--new">{t('clients.filterNewLabel')}</span> : row.last_visit_at && new Date(row.last_visit_at).toDateString() === new Date().toDateString() ? <span className="mova-client-row__trailing">{t('clients.todayLabel')}</span> : null}
        </Link>
      </li>)}</ul>
    </Card>}
  </main>;
}

export { ClientDetail, VisitNotesEditor } from './ClientScreens';

export function ClientImport() {
  const { t } = useTranslation();
  const { client, businessId } = useArtistBusiness();
  const [rows, setRows] = useState<ReturnType<typeof parseClientImportCsv>>([]);
  const [preview, setPreview] = useState<ClientImportPreview[]>([]);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState('');
  const running = useRef(false);

  const read = async (file: File) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setPreview([]);
    setError('');
    setDone(false);
    try {
      setRows(parseClientImportCsv(await file.text()));
      setKey(crypto.randomUUID());
    } catch {
      setRows([]);
      setError('clients.importFileInvalid');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const call = async (action: 'preview' | 'commit') => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const input = action === 'preview' ? rows : rows.map((row, index) => ({
        ...row, decision: preview[index]?.decision, target_client_id: preview[index]?.target_client_id,
      }));
      const result = await callFunction<{ preview: ClientImportPreview[] }>(
        client, businessId, 'client-import', { action, rows: input }, { 'Idempotency-Key': key },
      );
      if (action === 'preview') setPreview(result.preview);
      else setDone(true);
    } catch (failure) {
      const changed = failure instanceof Error && failure.message === 'IMPORT_PREVIEW_CHANGED';
      if (changed) {
        setPreview([]);
        setKey(crypto.randomUUID());
      }
      setError(changed ? 'clients.importPreviewChanged' : 'clients.error');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const update = (index: number, changes: Partial<Pick<ClientImportPreview, 'decision' | 'target_client_id'>>) => {
    setPreview((previous) => previous.map((item) => item.index === index ? { ...item, ...changes } : item));
    setKey(crypto.randomUUID());
  };

  const statuses: Record<ClientImportPreview['status'], string> = {
    new: 'clients.newClient', match: 'clients.exactDuplicate', review: 'clients.importReview',
    duplicate: 'clients.importRepeated', invalid: 'clients.importInvalidRow',
  };
  const unresolved = preview.some((item) => item.decision === null || (item.decision === 'merge' && !item.target_client_id));
  const ready = !unresolved && preview.some((item) => item.decision !== 'skip');
  const count = (status: ClientImportPreview['status']) => preview.filter((item) => item.status === status).length;

  return <main className="mova-page">
    <ScreenHeader title={t('clients.import')} onBack={() => history.back()} />
    <h1>{t('clients.import')}</h1>
    <Card>
      <p>{t('clients.importDescription')}</p>
      <TextField label={t('clients.csvFile')} type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void read(file);
        event.currentTarget.value = '';
      }} />
      <p>{rows.length} {t('clients.rows')}</p>
      <Button type="button" disabled={!rows.length || busy || done} onClick={() => void call('preview')}>{t('clients.previewImport')}</Button>
    </Card>
    {error && <p role="alert">{t(error)}</p>}
    {preview.length > 0 && <>
      <p>{t('clients.importedNoConsent')}</p>
      <p role="status">{t('clients.importCounts', {
        newCount: count('new'), exactCount: count('match'), reviewCount: count('review'),
        duplicateCount: count('duplicate'), invalidCount: count('invalid'),
      })}</p>
      {preview.map((item) => <Card key={item.index}>
        <strong>{t('clients.importRow', { number: item.row_number })}{item.name && ` · ${item.name}`}</strong>
        <p>{t(statuses[item.status])}</p>
        {item.issues.length > 0 && <ul>{item.issues.map((issue) => <li key={issue}>{t(`clients.importIssues.${issue}`)}</li>)}</ul>}
        {(item.status === 'review' || item.status === 'match') && <>
          <label className="mova-field">
            <span>{t('clients.decision')}</span>
            <select disabled={busy || done} value={item.decision ?? ''} onChange={(event) => {
              const value = event.target.value;
              const decision = value === 'merge' || value === 'keep_both' || value === 'skip' ? value : null;
              update(item.index, { decision, target_client_id: decision === 'merge' && item.matches.length === 1 ? item.matches[0]!.id : null });
            }}>
              <option value="">{t('clients.choose')}</option>
              {item.matches.length > 0 && <option value="merge">{t('clients.merge')}</option>}
              <option value="keep_both">{t('clients.keepBoth')}</option>
              <option value="skip">{t('clients.importSkip')}</option>
            </select>
          </label>
          {item.decision === 'merge' && <label className="mova-field">
            <span>{t('clients.mergeTarget')}</span>
            <select disabled={busy || done} value={item.target_client_id ?? ''} onChange={(event) => update(item.index, { target_client_id: event.target.value || null })}>
              <option value="">{t('clients.choose')}</option>
              {item.matches.map((match) => <option key={match.id} value={match.id}>{match.display_name}</option>)}
            </select>
          </label>}
        </>}
      </Card>)}
      <Button type="button" loading={busy} disabled={!ready || done} onClick={() => void call('commit')}>{t('clients.commitImport')}</Button>
    </>}
    {done && <p role="status">{t('clients.importComplete')}</p>}
  </main>;
}
