import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminErrorText, adminRpc } from '../admin-api';
import { formatDateTime } from '../admin-format';
import { Card, ConfirmDialog, ErrorNote, Loading, PageHead, Pill } from '../AdminPrimitives';
import { BlockPreview } from '../blog/BlockPreview';
import { BodyEditor } from '../blog/editor/BodyEditor';
import { HELP_APP_PATHS, HELP_SCREENS, HELP_TOPICS, type HelpTopic } from '../../help/help-catalog';
import {
  emptySupportDraft, needsReview, supportDraftErrors, supportDraftFromRecord, supportPayload, supportSlugify,
  type SupportDraft, type SupportFieldErrors,
} from './support-model';

export default function AdminSupportArticleEditorPage() {
  const { articleId = 'new' } = useParams();
  const isNew = articleId === 'new';
  const record = useQuery({
    queryKey: ['admin', 'support-article', articleId],
    queryFn: () => adminRpc<Record<string, unknown>>('mova_admin_support_article_get', { p_id: articleId }),
    enabled: !isNew,
    retry: false,
  });
  if (!isNew && record.isPending) return <Loading label="Loading article" />;
  if (!isNew && (record.isError || !record.data)) return <ErrorNote message={adminErrorText(record.error)} />;
  return <SupportEditor key={articleId} initial={record.data ? supportDraftFromRecord(record.data) : emptySupportDraft()} />;
}

type Busy = 'save' | 'check' | 'publish' | 'unpublish' | 'delete' | null;

function SupportEditor({ initial }: { initial: SupportDraft }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<SupportFieldErrors>({});
  const [busy, setBusy] = useState<Busy>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(() => {
    const flash = (location.state as { flash?: string } | null)?.flash;
    return flash ? { kind: 'ok', text: flash } : null;
  });
  const isSaved = draft.id !== null;
  const isPublished = draft.status === 'published';

  function set<K extends keyof SupportDraft>(key: K, value: SupportDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }
  function toggleScreen(key: string) {
    set('screens', draft.screens.includes(key) ? draft.screens.filter((item) => item !== key) : [...draft.screens, key].slice(0, 8));
  }
  function apply(record: Record<string, unknown>) {
    const saved = supportDraftFromRecord(record);
    setDraft(saved);
    if (saved.id) queryClient.setQueryData(['admin', 'support-article', saved.id], record);
    void queryClient.invalidateQueries({ queryKey: ['admin', 'support-articles'] });
    return saved;
  }

  /** Saves the fields; then publishes when asked. A published article updates live on save. */
  async function save(kind: 'save' | 'check' | 'publish') {
    setBanner(null);
    const found = supportDraftErrors(draft, kind === 'publish' || isPublished);
    setErrors(found);
    if (Object.keys(found).length) { setBanner({ kind: 'error', text: 'Fix the highlighted fields, then try again.' }); return; }
    setBusy(kind);
    try {
      let record = await adminRpc<Record<string, unknown>>('mova_admin_support_article_save', { p_id: draft.id, p_fields: supportPayload(draft), p_mark_reviewed: kind === 'check' || kind === 'publish' });
      const id = String(record.id);
      if (kind === 'publish' && record.status !== 'published') record = await adminRpc<Record<string, unknown>>('mova_admin_support_article_set_status', { p_id: id, p_status: 'published' });
      const text = kind === 'publish' ? 'Published. Stylists can find it in Mova Help now.'
        : kind === 'check' ? 'Saved and marked as checked against the app today.'
          : isPublished ? 'Saved. The live article is updated.' : 'Draft saved.';
      if (!isSaved) {
        queryClient.setQueryData(['admin', 'support-article', id], record);
        void queryClient.invalidateQueries({ queryKey: ['admin', 'support-articles'] });
        navigate(`/admin/support/${id}`, { replace: true, state: { flash: text } });
      } else {
        apply(record);
        setBanner({ kind: 'ok', text });
      }
    } catch (error) {
      setBanner({ kind: 'error', text: adminErrorText(error) });
    } finally { setBusy(null); }
  }

  async function unpublish() {
    if (!draft.id) return;
    setBusy('unpublish'); setBanner(null);
    try {
      apply(await adminRpc<Record<string, unknown>>('mova_admin_support_article_set_status', { p_id: draft.id, p_status: 'draft' }));
      setBanner({ kind: 'ok', text: 'Unpublished. Stylists no longer see it, and Mova Help stops answering from it.' });
    } catch (error) { setBanner({ kind: 'error', text: adminErrorText(error) }); } finally { setBusy(null); }
  }

  async function remove() {
    if (!draft.id) return;
    setBusy('delete');
    try {
      await adminRpc('mova_admin_support_article_delete', { p_id: draft.id });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'support-articles'] });
      navigate('/admin/support', { replace: true });
    } catch (error) {
      setBanner({ kind: 'error', text: adminErrorText(error) });
      setConfirmDelete(false);
    } finally { setBusy(null); }
  }

  const field = (label: string, key: keyof SupportFieldErrors | null, input: ReactNode, hint?: string) => (
    <label className="field">
      <span className="lbl">{label}</span>
      {input}
      {hint ? <span className="small muted">{hint}</span> : null}
      {key && errors[key] ? <span className="error-text" role="alert">{errors[key]}</span> : null}
    </label>
  );

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/admin/support">Support articles</Link><span aria-hidden="true">›</span><span aria-current="page">{isSaved ? 'Edit article' : 'New article'}</span></nav>
      <PageHead
        title={draft.title.trim() || 'New article'}
        sub={<>
          <Pill tone={isPublished ? 'ok' : 'off'}>{isPublished ? 'Published' : 'Draft'}</Pill>
          {draft.reviewedAt ? <span className="small muted"> Checked against the app {formatDateTime(draft.reviewedAt)}</span> : <span className="small muted"> Not checked against the app yet</span>}
          {isPublished && needsReview(draft.reviewedAt) ? <> <Pill tone="warn">Re-check</Pill></> : null}
        </>}
        actions={<>
          <button type="button" className="btn sm ghost" onClick={() => setShowPreview((v) => !v)} aria-pressed={showPreview}>{showPreview ? 'Edit' : 'Preview'}</button>
          {isPublished ? <button type="button" className="btn sm ghost" disabled={busy !== null} onClick={() => void unpublish()}>{busy === 'unpublish' ? 'Unpublishing…' : 'Unpublish'}</button> : null}
          <button type="button" className="btn sm ghost" disabled={busy !== null} onClick={() => void save('save')}>{busy === 'save' ? 'Saving…' : isPublished ? 'Save changes' : 'Save draft'}</button>
        </>}
      />
      {banner ? <p className={banner.kind === 'ok' ? 'notice' : 'error-text'} role={banner.kind === 'ok' ? 'status' : 'alert'}>{banner.text}</p> : null}

      {showPreview ? (
        <Card title={draft.title}>
          <p className="sub">{draft.summary}</p>
          <BlockPreview blocks={draft.body} />
          {draft.appPath !== '' ? <p className="small muted">Shows a “Take me there” button to {HELP_APP_PATHS.find((item) => item.path === draft.appPath)?.label ?? draft.appPath}.</p> : null}
        </Card>
      ) : (
        <div className="editor-cols">
          <div className="stack">
            <Card title="Article">
              {field('Title', 'title', <input className="input" value={draft.title} maxLength={120} onChange={(e) => set('title', e.target.value)} />, 'Write it the way a stylist would ask: “Turn off booking at one location”.')}
              {field('Short name (slug)', 'slug', <div className="row"><input className="input" value={draft.slug} maxLength={120} onChange={(e) => set('slug', e.target.value)} /><button type="button" className="btn sm ghost" onClick={() => set('slug', supportSlugify(draft.title))}>From title</button></div>)}
              {field(`Summary (${draft.summary.length}/240)`, 'summary', <textarea className="input" rows={2} maxLength={240} value={draft.summary} onChange={(e) => set('summary', e.target.value)} />, 'One sentence. It shows under the title in search results.')}
              {field('Search words (comma separated)', 'keywords', <input className="input" value={draft.keywords} onChange={(e) => set('keywords', e.target.value)} />, 'The words stylists actually type, like “no show”, “salon system”, “payout”.')}
            </Card>
            <BodyEditor initial={draft.body} onChange={(blocks) => set('body', blocks)} problem={errors.body} />
          </div>

          <div className="stack">
            <Card title="Publish">
              <p className="small muted">Check the steps against the app before publishing. Mova Help answers only from published articles.</p>
              <div className="stack">
                <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => void save('check')}>{busy === 'check' ? 'Saving…' : 'Save and mark checked today'}</button>
                {!isPublished ? <button type="button" className="btn pri" disabled={busy !== null} onClick={() => void save('publish')}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</button> : null}
              </div>
              {isSaved && !isPublished ? <button type="button" className="btn sm danger" disabled={busy !== null} onClick={() => setConfirmDelete(true)}>Delete draft</button> : null}
            </Card>

            <Card title="Where it shows">
              {field('Topic', null, <select className="select" value={draft.topic} onChange={(e) => set('topic', e.target.value as HelpTopic)}>
                {HELP_TOPICS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>)}
              <fieldset className="field">
                <legend className="lbl">Suggest it on these screens (up to 8)</legend>
                <div className="chip-grid">
                  {HELP_SCREENS.map((screen) => (
                    <label key={screen.key} className="row small"><input type="checkbox" checked={draft.screens.includes(screen.key)} disabled={!draft.screens.includes(screen.key) && draft.screens.length >= 8} onChange={() => toggleScreen(screen.key)} /> {screen.label}</label>
                  ))}
                </div>
              </fieldset>
              {field('“Take me there” goes to', null, <select className="select" value={draft.appPath} onChange={(e) => set('appPath', e.target.value)}>
                <option value="">No button</option>
                {HELP_APP_PATHS.filter((item) => item.path !== '').map((item) => <option key={item.path} value={item.path}>{item.label}</option>)}
              </select>)}
              {field('Order within its topic', null, <input className="input" type="number" min={0} max={10000} value={draft.sortOrder} onChange={(e) => set('sortOrder', Math.max(0, Math.min(10000, Number(e.target.value) || 0)))} />, 'Lower numbers show first.')}
            </Card>

            <Card title="Screenshots">
              <p className="small muted">Add a screenshot with the Image block in the body: paste an https:// link to the image and describe what it shows in the alt text. Circle the part you mean before you upload it.</p>
            </Card>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this draft?"
        body={<>&ldquo;{draft.title}&rdquo; will be removed for good.</>}
        confirmLabel="Delete draft"
        danger
        busy={busy === 'delete'}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
