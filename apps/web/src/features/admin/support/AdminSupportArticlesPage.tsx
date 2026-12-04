import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { adminErrorText, adminRpc } from '../admin-api';
import { formatCount, formatDateTime } from '../admin-format';
import { Card, Empty, ErrorNote, Kpi, Loading, PageHead, Pill, Segmented } from '../AdminPrimitives';
import { HELP_TOPICS, helpTopicLabel } from '../../help/help-catalog';
import { needsReview, type SupportStatus } from './support-model';

type Row = {
  id: string; slug: string; title: string; topic: string; status: SupportStatus; screens: string[];
  updated_at: string; reviewed_at: string | null; published_at: string | null;
  views_30d: number; helpful_30d: number; not_helpful_30d: number;
};
type List = { articles: Row[]; counts: { all: number; draft: number; published: number } };
type StatusFilter = 'all' | SupportStatus;

/** Share of "Was this helpful?" votes that said yes, or null with no votes yet. */
export function helpfulShare(yes: number, no: number): number | null {
  return yes + no === 0 ? null : Math.round((yes / (yes + no)) * 100);
}

export default function AdminSupportArticlesPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [topic, setTopic] = useState('');
  const [search, setSearch] = useState('');
  const [submitted, setSubmitted] = useState('');
  const list = useQuery({
    queryKey: ['admin', 'support-articles', status, topic, submitted],
    queryFn: () => adminRpc<List>('mova_admin_support_articles', { p_status: status, p_topic: topic || null, p_search: submitted || null }),
  });
  const d = list.data;
  const stale = d ? d.articles.filter((row) => row.status === 'published' && needsReview(row.reviewed_at)).length : 0;
  const views = d ? d.articles.reduce((sum, row) => sum + row.views_30d, 0) : 0;

  return (
    <>
      <PageHead
        title="Support articles"
        sub="What Mova Help shows stylists in the app, and what it answers from. Stylists only see published articles."
        actions={<>
          <Link className="btn sm ghost" to="/admin/help">Help usage</Link>
          <button type="button" className="btn pri sm" onClick={() => navigate('/admin/support/new')}>New article</button>
        </>}
      />
      {d ? (
        <div className="kpi-grid">
          <Kpi label="Published" value={formatCount(d.counts.published)} />
          <Kpi label="Drafts" value={formatCount(d.counts.draft)} note={d.counts.draft > 0 ? 'Check each one, then publish' : 'All published'} />
          <Kpi label="Article views, last 30 days" value={formatCount(views)} note="In this view" />
          <Kpi label="Not checked in 90 days" value={formatCount(stale)} note={stale > 0 ? 'Re-check against the app' : 'All up to date'} />
        </div>
      ) : null}
      <div className="toolbar">
        <Segmented
          variant="chips"
          label="Article status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'All', count: d?.counts.all },
            { value: 'published', label: 'Published', count: d?.counts.published },
            { value: 'draft', label: 'Drafts', count: d?.counts.draft },
          ]}
        />
        <form className="row toolbar-form" onSubmit={(event) => { event.preventDefault(); setSubmitted(search.trim()); }}>
          <input className="input" type="search" aria-label="Search articles" placeholder="Search titles or search words" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="select" aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">All topics</option>
            {HELP_TOPICS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <button type="submit" className="btn sm ghost">Search</button>
        </form>
      </div>
      <ErrorNote message={list.isError ? adminErrorText(list.error) : null} />
      {list.isPending ? <Loading label="Loading articles" /> : null}
      {d && d.articles.length === 0 ? <Empty>No articles match this view. <Link to="/admin/support/new">Write one</Link>.</Empty> : null}
      {d && d.articles.length > 0 ? (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr className="th"><th>Article</th><th>Status</th><th>Topic</th><th>Views (30 days)</th><th>Helpful</th><th>Checked</th></tr></thead>
          <tbody>
            {d.articles.map((row) => {
              const share = helpfulShare(row.helpful_30d, row.not_helpful_30d);
              return (
                <tr key={row.id} className="tr">
                  <td>
                    <Link to={`/admin/support/${row.id}`}>{row.title}</Link>
                    <div className="small muted">{row.slug}</div>
                  </td>
                  <td><Pill tone={row.status === 'published' ? 'ok' : 'off'}>{row.status === 'published' ? 'Published' : 'Draft'}</Pill></td>
                  <td className="small">{helpTopicLabel(row.topic)}</td>
                  <td>{formatCount(row.views_30d)}</td>
                  <td className="small">{share === null ? <span className="muted">No votes</span> : <>{share}% yes <span className="muted">({row.helpful_30d + row.not_helpful_30d})</span></>}</td>
                  <td className="small">{row.reviewed_at ? formatDateTime(row.reviewed_at) : <span className="muted">Never</span>}{row.status === 'published' && needsReview(row.reviewed_at) ? <div><Pill tone="warn">Re-check</Pill></div> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ) : null}
      <Card className="small muted">Published articles update for stylists as soon as you save them. Unpublish an article to take it out of Mova Help.</Card>
    </>
  );
}
