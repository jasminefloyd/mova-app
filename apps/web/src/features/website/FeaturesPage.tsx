import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { MetaFunction } from 'react-router';
import { signupOfferHref } from '../billing/signup-offer';
import { conciergeEnabled, trialMarketingEnabled } from '../../lib/env';
import { ButtonLink, Eyebrow, JsonLd, useSiteShell } from './parts';
import { breadcrumbLd, pageMeta, PLAN_PRICES, shellFromMatches, softwareLd } from './seo';
import './features.css';

export const meta: MetaFunction = ({ matches }) => pageMeta('features', shellFromMatches(matches));

const MEDIA = '/media/features';
const STEP_MS = 5000;
const SLIDE_MS = 4000;

const steps = [
  { key: 'page', image: 'page' },
  { key: 'booking', image: 'booking' },
  { key: 'book', image: 'home' },
  { key: 'calendar', image: 'calendar' },
  { key: 'paid', image: 'get-paid' },
] as const;

const alsoIncluded = ['notes', 'emails', 'reviews', 'reports', 'googleCalendar', 'languages'] as const;

const growthPrice = PLAN_PRICES.find(plan => plan.key === 'growth')?.price;

const screen = (name: string) => ({ src: `${MEDIA}/${name}.webp`, srcSet: `${MEDIA}/${name}-480.webp 480w, ${MEDIA}/${name}.webp 780w` });

function useMedia(query: string, initial = false) {
  const [matches, setMatches] = useState(initial);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update(); list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={direction === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>;
}
function Check() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}

/** Desktop: five timed steps beside one phone. Phones: feature tabs over a swipeable carousel. */
function Tour() {
  const { t } = useTranslation();
  const reduced = useMedia('(prefers-reduced-motion: reduce)', true);
  const mobile = useMedia('(max-width: 760px)');
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  const [slide, setSlide] = useState(0);
  const [touched, setTouched] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const running = !mobile && !reduced && !paused && !hover;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setStep(current => (current + 1) % steps.length), STEP_MS);
    return () => window.clearInterval(timer);
  }, [running, restartKey]);

  useEffect(() => {
    if (!mobile || reduced || touched) return;
    const timer = window.setTimeout(() => {
      const element = track.current;
      element?.scrollTo({ left: ((slide + 1) % steps.length) * element.clientWidth, behavior: 'smooth' });
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [mobile, reduced, touched, slide]);

  const select = (index: number) => { setStep((index + steps.length) % steps.length); setRestartKey(key => key + 1); };
  const goSlide = (index: number) => {
    setTouched(true);
    track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
  };
  const text = (key: string, field: string) => t(`website.featuresPage.steps.${key}.${field}`);

  return <>
    <div className="features-tour__desk" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <ol className="features-tour__steps" aria-label={t('website.features.eyebrow')}>
        {steps.map((item, index) => <li key={item.key}>
          <button type="button" className={index === step ? 'is-on' : 'is-off'} aria-pressed={index === step} onClick={() => select(index)}>
            <span className="features-tour__title">{text(item.key, 'title')}</span>
            <span className="features-tour__line">{text(item.key, 'line')}</span>
            {index === step && running && <span className="features-tour__progress" aria-hidden="true" key={`${step}-${restartKey}`}><i style={{ animationDuration: `${STEP_MS}ms` } as CSSProperties} /></span>}
          </button>
        </li>)}
      </ol>
      <div className="features-tour__stage">
        <div className="features-phone"><div className="features-phone__screen">
          {steps.map((item, index) => <img key={item.key} className={index === step ? 'is-on' : ''} {...screen(item.image)} sizes="280px"
            alt={index === step ? text(item.key, 'alt') : ''} aria-hidden={index !== step} width={780} height={1688} loading={index === 0 ? 'eager' : 'lazy'} decoding="async" />)}
        </div></div>
        <div className="features-tour__controls">
          <button type="button" aria-label={t('website.featuresPage.previous')} onClick={() => select(step - 1)}><Chevron direction="left" /></button>
          <button type="button" aria-label={t(paused ? 'website.featuresPage.play' : 'website.featuresPage.pause')} onClick={() => setPaused(value => !value)}>
            {paused
              ? <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>}
          </button>
          <button type="button" aria-label={t('website.featuresPage.next')} onClick={() => select(step + 1)}><Chevron direction="right" /></button>
        </div>
      </div>
    </div>

    <div className="features-tour__mob">
      <div className="features-tour__tabs" role="group" aria-label={t('website.featuresPage.tabsLabel')}>
        {steps.map((item, index) => <button key={item.key} type="button" className={index === slide ? 'is-on' : ''} aria-pressed={index === slide} onClick={() => goSlide(index)}>{text(item.key, 'tab')}</button>)}
      </div>
      <div className="features-tour__track" ref={track} aria-roledescription="carousel" aria-label={t('website.featuresPage.tourLabel')}
        onScroll={event => { const element = event.currentTarget; if (!element.clientWidth) return; const index = Math.round(element.scrollLeft / element.clientWidth); if (index !== slide) setSlide(index); }}
        onTouchStart={() => setTouched(true)} onPointerDown={() => setTouched(true)}>
        {steps.map((item, index) => <div className="features-tour__slide" key={item.key} aria-label={t('website.featuresPage.slideOf', { index: index + 1, count: steps.length })}>
          <div className="features-phone features-phone--slide"><div className="features-phone__screen">
            <img className="is-on" {...screen(item.image)} sizes="214px" alt={text(item.key, 'alt')} width={780} height={1688} loading="lazy" decoding="async" />
          </div></div>
          <p className="features-tour__caption"><b>{text(item.key, 'title')}</b><span>{text(item.key, 'line')}</span></p>
        </div>)}
      </div>
    </div>
  </>;
}

export default function FeaturesPage() {
  const { t } = useTranslation();
  const shell = useSiteShell();
  return <div className="features-page">
    <JsonLd data={softwareLd(shell)} />
    <JsonLd data={breadcrumbLd(shell, [[t('website.nav.features'), '/features']])} />

    <section className="mova-site__container features-hero" aria-labelledby="feat-h">
      <Eyebrow>{t('website.features.eyebrow')}</Eyebrow>
      <h1 id="feat-h" className="mova-site__h1">{t('website.featuresPage.h1')}</h1>
      <p className="mova-site__lead">{t('website.featuresPage.lead')}</p>
      <ButtonLink to="/signup">{t('website.nav.startFree')}</ButtonLink>
    </section>

    <section className="mova-site__container features-section" aria-label={t('website.featuresPage.tourLabel')}>
      <Tour />
      <ul className="features-also" aria-label={t('website.featuresPage.alsoLabel')}>
        {alsoIncluded.map(key => <li key={key}>
          <span className="features-also__tick"><Check /></span>
          <span>{t(`website.featuresPage.also.${key}.title`)}<small>{t(`website.featuresPage.also.${key}.detail`)}</small></span>
        </li>)}
      </ul>
    </section>

    <section id="growth" className="features-ai" aria-labelledby="ai-h">
      <div className="mova-site__container features-section">
        <Eyebrow>{trialMarketingEnabled ? t('website.featuresPage.aiEyebrowTrial') : t('website.featuresPage.aiEyebrowPrice', { price: growthPrice })}</Eyebrow>
        <h2 id="ai-h">{t(conciergeEnabled ? 'website.featuresPage.aiTitle' : 'website.featuresPage.aiTitleNoConcierge')}</h2>
        <div className={`features-ai__grid${conciergeEnabled ? '' : ' features-ai__grid--two'}`}>
          <article id="pricepilot" className="features-ai__card">
            <h3>{t('website.features.tools.pricePilot.title')}</h3>
            <p>{t('website.featuresPage.pricePilotBody')}</p>
            <div className="features-ai__shot"><img {...screen('price-pilot')} sizes="200px" alt={t('website.featuresPage.pricePilotAlt')} width={780} height={1688} loading="lazy" decoding="async" /></div>
          </article>
          {conciergeEnabled && <article id="concierge" className="features-ai__card">
            <h3>{t('website.featuresPage.conciergeTitle')}</h3>
            <p>{t('website.featuresPage.conciergeBody')}</p>
            <div className="features-ai__shot features-ai__shot--bottom"><img {...screen('concierge')} sizes="200px" alt={t('website.featuresPage.conciergeAlt')} width={780} height={1688} loading="lazy" decoding="async" /></div>
          </article>}
          <article id="revenue" className="features-ai__card">
            <h3>{t('website.featuresPage.revenueTitle')}</h3>
            <p>{t('website.featuresPage.revenueBody')}</p>
            <div className="features-ai__forecast" role="img" aria-label={t('website.featuresPage.forecastLabel')}>
              <span>{t('website.featuresPage.forecastEyebrow')}</span>
              <b>$4,860</b>
              <div className="features-ai__bar"><i className="is-booked" /><i className="is-likely" /></div>
              <span>{t('website.featuresPage.forecastLine')}</span>
            </div>
          </article>
        </div>
        <div className="features-ai__actions">
          <ButtonLink to={signupOfferHref(trialMarketingEnabled ? 'growth-trial' : 'ai_growth')} variant="peach">{t(trialMarketingEnabled ? 'website.featuresPage.trialCta' : 'website.pricing.chooseGrowth')}</ButtonLink>
          <Link className="features-ai__ghost" to="/pricing">{t('website.features.comparePlans')}</Link>
        </div>
      </div>
    </section>

    <section className="mova-site__container features-end" aria-labelledby="end-h">
      <div className="features-end__box">
        <h2 id="end-h">{t('website.featuresPage.endTitle')}</h2>
        <ButtonLink to="/signup">{t('website.nav.startFree')}</ButtonLink>
      </div>
    </section>
  </div>;
}
