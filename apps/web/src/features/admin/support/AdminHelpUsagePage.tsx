import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { adminErrorText, adminRpc } from '../admin-api';
import { formatCount, formatDateTime, formatMoneyMinor, formatPercent } from '../admin-format';
import { Card, Empty, ErrorNote, Kpi, Loading, PageHead, Pill, Segmented } from '../AdminPrimitives';
import { helpfulShare } from './AdminSupportArticlesPage';

type Period = '7' | '30' | '90';
export type HelpUsage = {
  days: number;
  switch_enabled: boolean;
  month_spend_micros: number;
  totals: {
    opens: number; searches: number; searches_no_results: number; article_views: number; take_me_there: number;
    walkthroughs_started: number; walkthroughs_done: number; stylists: number;
    questions: number; answered: number; unsure: number; failed: number; helpful_yes: number; helpful_no: number;
    cost_micros: number; avg_latency_ms: number | null; handoffs: number;
  };
  daily: { day: string; opens: number; questions: number }[];
  top_questions: { text: string; count: number }[];
  gaps: { text: string; kind: 'unsure' | 'search'; count: number }[];
  articles: { slug: string; title: string; views: number; cited: number; helpful_yes: number; helpful_no: number }[];
  handoffs: { created_at: string; question: string | null; support_message_id: string | null; business: string | null }[];
};

/** The monthly spend cap for answers, matching HELP_MONTHLY_CAP_MICROS in the help-chat function's default. */
export const HELP_CAP_MICROS = 20_000_000;

/** Micro-dollars (millionths of a dollar) shown as dollars and cents. */
export function microsToDollars(micros: number): string {
  return formatMoneyMinor(Math.round(micros / 10_000));
}

export default function AdminHelpUsagePage() {
  const [period, setPeriod] = useState<Period>('30');
  const usage = useQuery({
    queryKey: ['admin', 'help-usage', period],
    queryFn: () => adminRpc<HelpUsage>('mova_admin_help_usage', { p_days: Number(period) }),
  });
  const d = usage.data;
  const t = d?.totals;
  const share = t ? helpfulShare(t.helpful_yes, t.helpful_no) : null;
  const maxDay = d ? Math.max(1, ...d.daily.map((day) => day.opens + day.questions)) : 1;

  return (
    <>
      <PageHead
        title="Help usage"
        sub="How stylists use Mova Help: what they open, what they ask, where answers fall short, and what goes to a person."
        actions={<Link className="btn sm ghost" to="/admin/support">Support articles</Link>}
      />
      <div className="toolbar">
        <Segmented variant="chips" label="Period" value={period} onChange={setPeriod}
          options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />
        {d ? <span className="small">Answers <Pill tone={d.switch_enabled ? 'ok' : 'off'}>{d.switch_enabled ? 'On' : 'Off'}</Pill> <Link to="/admin/flags">Change in Feature switches</Link></span> : null}
      </div>
      <ErrorNote message={usage.isError ? adminErrorText(usage.error) : null} />
      {usage.isPending ? <Loading label="Loading Help usage" /> : null}
      {d && t ? <>
        <div className="kpi-grid">
          <Kpi label="Times Help was opened" value={formatCount(t.opens)} note={`${formatCount(t.stylists)} stylists`} />
          <Kpi label="Article views" value={formatCount(t.article_views)} note={`${formatCount(t.take_me_there)} Take me there taps`} />
          <Kpi label="Searches" value={formatCount(t.searches)} note={t.searches ? `${formatPercent(t.searches_no_results, t.searches)} found nothing` : 'None yet'} />
          <Kpi label="Questions asked" value={formatCount(t.questions)} note={t.questions ? `${formatPercent(t.answered, t.questions)} answered from articles` : 'None yet'} />
          <Kpi label="Answers marked helpful" value={share === null ? '—' : `${share}%`} note={`${formatCount(t.helpful_yes + t.helpful_no)} votes`} />
          <Kpi label="Sent to a person" value={formatCount(t.handoffs)} note={<Link to="/admin/inbox">Open Support inbox</Link>} />
          <Kpi label="Walkthroughs" value={formatCount(t.walkthroughs_started)} note={`${formatCount(t.walkthroughs_done)} finished`} />
          <Kpi label="Answer cost this period" value={microsToDollars(t.cost_micros)} note={`This month ${microsToDollars(d.month_spend_micros)} of ${microsToDollars(HELP_CAP_MICROS)} cap${t.avg_latency_ms ? ` · ${(t.avg_latency_ms / 1000).toFixed(1)}s average` : ''}`} />
        </div>

        <Card title="Per day" aside={<span className="small muted">Opens and questions</span>}>
          {d.daily.length === 0 ? <p className="small muted">No Help activity in this period.</p> : <div className="stack">
            {d.daily.map((day) => <div key={day.day} className="bar-row small">
              <span>{day.day}</span>
              <span className="bar" aria-hidden="true"><i style={{ width: `${((day.opens + day.questions) / maxDay) * 100}%` }} /></span>
              <span>{day.opens + day.questions}</span>
            </div>)}
          </div>}
        </Card>

        <Card title="Gaps to write" aside={<span className="small muted">Questions Help couldn’t answer and searches with no results</span>}>
          {d.gaps.length === 0 ? <p className="small muted">No gaps in this period.</p> : <ul className="list">
            {d.gaps.map((gap, index) => <li key={`${gap.kind}-${index}`} className="row small">
              <span>“{gap.text}”</span>
              <Pill tone={gap.kind === 'unsure' ? 'warn' : 'off'}>{gap.kind === 'unsure' ? 'Not sure' : 'No results'}</Pill>
              <span className="muted">×{gap.count}</span>
            </li>)}
          </ul>}
          <p className="small muted">Write or update an article for a repeated gap, then publish it. Help answers from it right away.</p>
        </Card>

        <Card title="Top questions">
          {d.top_questions.length === 0 ? <p className="small muted">No questions in this period.</p> : <ul className="list">
            {d.top_questions.map((item, index) => <li key={index} className="row small"><span>“{item.text}”</span><span className="muted">×{item.count}</span></li>)}
          </ul>}
        </Card>

        <Card title="Articles" className="pad0">
          {d.articles.length === 0 ? <div className="pad"><Empty>No article activity in this period.</Empty></div> : <div className="tbl-wrap"><table className="tbl">
            <thead><tr className="th"><th>Article</th><th>Views</th><th>Used in answers</th><th>Helpful</th></tr></thead>
            <tbody>{d.articles.map((row) => {
              const rowShare = helpfulShare(row.helpful_yes, row.helpful_no);
              return <tr key={row.slug} className="tr">
                <td>{row.title}<div className="small muted">{row.slug}</div></td>
                <td>{formatCount(row.views)}</td>
                <td>{formatCount(row.cited)}</td>
                <td className="small">{rowShare === null ? <span className="muted">No votes</span> : `${rowShare}% yes`}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        </Card>

        <Card title="Recent hand-offs" aside={<Link className="small" to="/admin/inbox">Support inbox</Link>}>
          {d.handoffs.length === 0 ? <p className="small muted">Nothing sent to a person in this period.</p> : <ul className="list">
            {d.handoffs.map((item, index) => <li key={index} className="row small">
              <span className="muted">{formatDateTime(item.created_at)}</span>
              <span>{item.question ? `“${item.question}”` : 'No question text'}</span>
              {item.business ? <span className="muted">{item.business}</span> : null}
            </li>)}
          </ul>}
        </Card>
        <Card className="small muted">Mova Help never shows stylists anything but published articles and their own settings. Questions are kept so you can find gaps; they don’t include client details.</Card>
      </> : null}
    </>
  );
}
