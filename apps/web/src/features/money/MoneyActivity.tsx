import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, ErrorState, TextField } from '../../components';
import type { useArtistBusiness } from '../settings/useArtistBusiness';

type DateRange = { start: string; end: string };
type Cursor = { id: string; created_at: string };
type Activity = { id: string; category: string; amount_minor: number; activity_date: string; client_name: string; service_name: string; payment_method: string | null };
type ActivityPage = { activity: Activity[]; next_cursor: Cursor | null };

const periods = ['days7', 'days14', 'days28', 'months3', 'months6', 'custom'] as const;
type Period = typeof periods[number];
const dayCounts = { days7: 7, days14: 14, days28: 28 };

function calendarDate(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function presetRange(period: Exclude<Period, 'custom'>): DateRange {
  const today = new Date();
  const start = new Date(today);
  if (period === 'months3' || period === 'months6') {
    start.setDate(1);
    start.setMonth(start.getMonth() - (period === 'months3' ? 3 : 6));
    const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    start.setDate(Math.min(today.getDate(), lastDay));
  } else {
    start.setDate(start.getDate() - (dayCounts[period] - 1));
  }
  return { start: calendarDate(start), end: calendarDate(today) };
}

type Props = Pick<ReturnType<typeof useArtistBusiness>, 'client' | 'businessId'>;

export function MoneyActivity({ client, businessId }: Props) {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState<Period>('days7');
  const [draft, setDraft] = useState<DateRange>(() => presetRange('days7'));
  const [custom, setCustom] = useState<DateRange | null>(null);
  const range = period === 'custom' ? custom : presetRange(period);
  const query = useInfiniteQuery({
    queryKey: ['money-activity', businessId, range?.start, range?.end],
    enabled: Boolean(client && businessId && range),
    initialPageParam: null as Cursor | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!client || !businessId || !range) throw new Error('Missing activity range or business');
      const { data, error } = await client.functions.invoke<{ data?: ActivityPage }>('money-summary', {
        headers: { 'x-mova-artist-business-id': businessId },
        body: { activity_range: range, cursor: pageParam },
        signal,
      });
      const page = data?.data;
      if (error || !Array.isArray(page?.activity)) throw new Error('Unable to load activity');
      return page;
    },
    getNextPageParam: page => page.next_cursor ?? undefined,
    retry: false,
  });
  const activity = query.data?.pages.flatMap(page => page.activity) ?? [];
  const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const currency = new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'currency', currency: 'USD' });

  return <section className="mova-money-activity" aria-labelledby="mova-money-activity-heading">
    <div className="mova-money-activity__heading">
      <h2 id="mova-money-activity-heading">{t('money.recentActivity')}</h2>
      <select className="mova-input mova-money-activity__period" aria-label={t('money.activityPeriod')} value={period}
        onChange={event => {
          const next = event.currentTarget.value as Period;
          if (next === 'custom') {
            setDraft(custom ?? range ?? presetRange('days7'));
            setCustom(null);
          }
          setPeriod(next);
        }}>
        {periods.map(option => <option key={option} value={option}>{t(`money.activityRanges.${option}`)}</option>)}
      </select>
    </div>
    {period === 'custom' && <form className="mova-money-activity__range" onSubmit={event => {
      event.preventDefault();
      if (draft.start && draft.end && draft.start <= draft.end) setCustom(draft);
    }}>
      <TextField type="date" label={t('money.activityStart')} value={draft.start} max={draft.end || undefined} required
        onChange={event => setDraft({ ...draft, start: event.currentTarget.value })} />
      <TextField type="date" label={t('money.activityEnd')} value={draft.end} min={draft.start || undefined} required
        onChange={event => setDraft({ ...draft, end: event.currentTarget.value })} />
      <Button type="submit" variant="secondary">{t('money.activityApply')}</Button>
    </form>}
    {range && (query.isPending
      ? <p role="status" aria-busy="true">{t('money.activityLoading')}</p>
      : query.isError && !activity.length
        ? <ErrorState title={t('money.activityError')} retryLabel={t('money.activityRetry')} onRetry={() => void query.refetch()} />
        : activity.length
          ? <ul>{activity.map(item => <li key={item.id}>
            <span>
              <strong>{t(`money.activity.${item.category}`, { defaultValue: t('money.activity.other') })} · {item.client_name}</strong>
              <small>{dateFormat.format(new Date(item.activity_date))} · {item.payment_method ? t(`money.methods.${item.payment_method}`, { defaultValue: t('money.methods.other') }) : item.service_name}</small>
            </span>
            <b>{currency.format(item.amount_minor / 100)}</b>
          </li>)}</ul>
          : <EmptyState title={t('money.empty')} />)}
    {query.isFetchNextPageError && <p role="alert">{t('money.activityError')}</p>}
    {query.hasNextPage && <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {t(query.isFetchNextPageError ? 'money.activityRetry' : 'money.activityMore')}
    </Button>}
  </section>;
}
