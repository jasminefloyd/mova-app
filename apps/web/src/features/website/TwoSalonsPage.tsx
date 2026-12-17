import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import type { MetaFunction } from 'react-router';
import { Eyebrow, JsonLd, useSiteShell } from './parts';
import { breadcrumbLd, shellFromMatches, socialMeta } from './seo';
import { trackDiscoveryDemoPlay } from './discovery-analytics';
import './two-salons.css';

export const meta: MetaFunction = ({ matches }) => {
  const shell = shellFromMatches(matches);
  return socialMeta({
    title: 'Work at Two Salons? Give Clients One Booking Link | Mova',
    description: 'Show clients one profile with the right services, prices and booking hours for each salon where you work.',
    canonical: `${shell.publicBaseUrl}/two-salons`, base: shell.publicBaseUrl,
  });
};

const MEDIA = '/media/two-salons';
const screenSet = (image: string) => `${image.replace('.webp', '-480.webp')} 480w, ${image} 780w`;
const STEP_MS = 5000;
const SLIDE_MS = 4000;

const steps = [
  { title: 'They open your link', detail: 'Your page lists both salons, your services and your prices.', tag: 'mova-beauty.co/a/jade-rivera', dot: 'peach', image: `${MEDIA}/profile.webp`, alt: 'Jade Rivera’s booking page listing Marigold Salon and Halcyon Suites with her services and prices' },
  { title: 'Tuesday shows Marigold', detail: 'Tuesday to Thursday, clients only see Marigold Salon’s hours, 10 to 6.', tag: 'Marigold Salon · Tue–Thu · 10–6', dot: 'teal', image: `${MEDIA}/tuesday-marigold.webp`, alt: 'Booking screen on Tuesday showing times at Marigold Salon from 10 AM' },
  { title: 'Friday shows Halcyon', detail: 'Friday and Saturday, the same link shows Halcyon Suites, 9 to 3.', tag: 'Halcyon Suites · Fri–Sat · 9–3', dot: 'forest', image: `${MEDIA}/friday-halcyon.webp`, alt: 'Booking screen on Friday showing times at Halcyon Suites from 9 AM' },
  { title: 'Booked at the right place', detail: 'The confirmation names the salon, the day and the time.', tag: 'Booked · Fri 11:00 AM · Halcyon Suites', dot: 'peach', image: `${MEDIA}/booked.webp`, alt: 'Confirmation: booked with Jade Rivera on Friday at 11 AM at Halcyon Suites' },
] as const;
const slides = [steps[1], steps[2]] as const;

const VIDEO = { name: 'How to book clients at two salons with one link', path: '/media/mova-two-salons-16x9.mp4', poster: `${MEDIA}/poster-16x9.jpg`, uploaded: '2026-12-16T18:33:35-05:00' } as const;

/** The 30-second demo as it plays on this page. The transcript is the same text the page shows. */
function videoLd(base: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: VIDEO.name,
    description: 'A stylist who works at two salons shares one Mova link. Tuesday shows Marigold Salon’s hours, Friday shows Halcyon Suites, and the confirmation names the right salon.',
    thumbnailUrl: `${base}${VIDEO.poster}`,
    contentUrl: `${base}${VIDEO.path}`,
    embedUrl: `${base}/two-salons#two-salons-demo`,
    uploadDate: VIDEO.uploaded,
    duration: 'PT30S',
    inLanguage: 'en-US',
    transcript: steps.map(item => `${item.title}. ${item.detail}`).join(' '),
    publisher: { '@id': `${base}/#organization` },
  };
}
const slideLabels = ['Tuesday · Marigold', 'Friday · Halcyon'] as const;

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

const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)', true);

function PlayIcon({ size = 26 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>;
}
function PauseIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>;
}
function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={direction === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>;
}
function Arrow() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}
function Check() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}
function LinkIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></svg>;
}

/** The 30-second 16:9 demo on every screen size: poster + play button, then the video, then an end panel. */
function DemoPlayer() {
  const [state, setState] = useState<'ready' | 'playing' | 'ended'>('ready');
  const video = useRef<HTMLVideoElement>(null);
  const tracked = useRef(false);
  const play = () => {
    setState('playing');
    requestAnimationFrame(() => {
      const element = video.current;
      if (!element) return;
      element.currentTime = 0;
      void element.play().catch(() => setState('ready'));
    });
  };
  return <figure className="two-salons__demo-figure" id="two-salons-demo">
    <div className="two-salons__demo">
      {state === 'ready' && <>
        <picture><source srcSet={`${MEDIA}/poster-16x9-960.webp 960w, ${MEDIA}/poster-16x9.webp 1920w`} sizes="(max-width: 760px) 100vw, 860px" type="image/webp" /><img className="two-salons__demo-poster" src={`${MEDIA}/poster-16x9.jpg`} alt="" width={1920} height={1080} fetchPriority="high" /></picture>
        <button className="two-salons__play" type="button" aria-label="Play the 30-second demo" onClick={play}>
          <span className="two-salons__play-dot"><PlayIcon /></span>
          <span className="two-salons__play-label">Watch the 30-second demo</span>
        </button>
      </>}
      {state !== 'ready' && <video ref={video} className="two-salons__demo-video" src={VIDEO.path} poster={VIDEO.poster}
        controls playsInline preload="none"
        onPlay={() => { if (!tracked.current) { tracked.current = true; trackDiscoveryDemoPlay('/two-salons'); } }}
        onEnded={() => { tracked.current = false; setState('ended'); }}>
        Your browser does not support embedded video.
      </video>}
      {state === 'ended' && <div className="two-salons__demo-end">
        <span className="two-salons__demo-logo">mova</span>
        <div className="two-salons__demo-end-actions">
          <Link className="mova-site__button two-salons__ivory-button" to="/signup" data-discovery-placement="hero">Set up your booking page <Arrow /></Link>
          <button className="two-salons__ghost-button" type="button" onClick={play}>Watch again</button>
        </div>
      </div>}
    </div>
    <figcaption className="two-salons__caption"><span>0:30</span><span>Captions on screen, sound optional</span></figcaption>
  </figure>;
}

function Phone({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`two-salons__phone ${className}`}><div className="two-salons__phone-screen">{children}</div></div>;
}

/** Desktop: four timed steps beside one phone. Phones: a Tuesday / Friday toggle over a swipeable carousel. */
function Walkthrough() {
  const reduced = useReducedMotion();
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

  const goSlide = (index: number) => {
    setTouched(true);
    track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (!mobile || reduced || touched) return;
    const timer = window.setTimeout(() => {
      const element = track.current;
      element?.scrollTo({ left: ((slide + 1) % slides.length) * element.clientWidth, behavior: 'smooth' });
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [mobile, reduced, touched, slide]);

  const select = (index: number) => { setStep((index + steps.length) % steps.length); setRestartKey(key => key + 1); };
  const active = steps[step]!;

  return <>
    <div className="two-salons__walk-desktop" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <ol className="two-salons__steps" aria-label="How clients book you">
        {steps.map((item, index) => <li key={item.title}>
          <button type="button" className={index === step ? 'is-on' : 'is-off'} aria-pressed={index === step} onClick={() => select(index)}>
            <span className="two-salons__step-n">{index + 1}</span>
            <span className="two-salons__step-title">{item.title}</span>
            <span className="two-salons__step-line">{item.detail}</span>
            {index === step && running && <span className="two-salons__progress" aria-hidden="true" key={`${step}-${restartKey}`}><i style={{ animationDuration: `${STEP_MS}ms` } as CSSProperties} /></span>}
          </button>
        </li>)}
      </ol>
      <div className="two-salons__stage">
        <span className="two-salons__where"><i data-dot={active.dot} aria-hidden="true" />{active.tag}</span>
        <Phone className="two-salons__phone--large">
          {steps.map((item, index) => <img key={item.title} className={index === step ? 'is-on' : ''} src={item.image} srcSet={screenSet(item.image)} sizes="320px" alt={index === step ? item.alt : ''} aria-hidden={index !== step} width={780} height={1688} loading="lazy" decoding="async" />)}
        </Phone>
        <div className="two-salons__controls">
          <button type="button" aria-label="Previous step" onClick={() => select(step - 1)}><Chevron direction="left" /></button>
          <button type="button" aria-label={paused ? 'Play the walkthrough' : 'Pause the walkthrough'} onClick={() => setPaused(value => !value)}>{paused ? <PlayIcon size={16} /> : <PauseIcon />}</button>
          <button type="button" aria-label="Next step" onClick={() => select(step + 1)}><Chevron direction="right" /></button>
          <span>{step + 1} of {steps.length}</span>
        </div>
      </div>
    </div>

    <div className="two-salons__walk-mobile">
      <div className="two-salons__toggle" role="group" aria-label="Choose a day">
        {slideLabels.map((label, index) => <button key={label} type="button" className={index === slide ? 'is-on' : ''} aria-pressed={index === slide} onClick={() => goSlide(index)}>
          <i data-dot={index === 0 ? 'teal' : 'forest'} aria-hidden="true" />{label}
        </button>)}
      </div>
      <div className="two-salons__track" ref={track} aria-roledescription="carousel" aria-label="Tuesday and Friday booking screens"
        onScroll={event => { const element = event.currentTarget; if (!element.clientWidth) return; const index = Math.round(element.scrollLeft / element.clientWidth); if (index !== slide) setSlide(index); }}
        onTouchStart={() => setTouched(true)} onPointerDown={() => setTouched(true)}>
        {slides.map((item, index) => <div className="two-salons__slide" key={item.title} aria-label={`${index + 1} of ${slides.length}`}>
          <Phone className="two-salons__phone--slide"><img className="is-on" src={item.image} srcSet={screenSet(item.image)} sizes="236px" alt={item.alt} width={780} height={1688} loading="lazy" decoding="async" /></Phone>
          <p className="two-salons__slide-caption"><strong><i data-dot={item.dot} aria-hidden="true" />{item.title}</strong><span>{item.detail}</span></p>
        </div>)}
      </div>
    </div>
  </>;
}

const salonRules = [
  { name: 'Marigold Salon', dot: 'teal', days: 'Tuesday to Thursday', hours: '10 AM to 6 PM' },
  { name: 'Halcyon Suites', dot: 'forest', days: 'Friday and Saturday', hours: '9 AM to 3 PM' },
] as const;

function SalonCard({ salon }: { salon: typeof salonRules[number] }) {
  return <article className="two-salons__salon-card"><h3><i data-dot={salon.dot} aria-hidden="true" />{salon.name}</h3><dl><dt>Days</dt><dd>{salon.days}</dd><dt>Hours</dt><dd>{salon.hours}</dd></dl></article>;
}

export default function TwoSalonsPage() {
  const shell = useSiteShell();
  return <main className="two-salons">
    <JsonLd data={breadcrumbLd(shell, [['Work at two salons', '/two-salons']])} />
    <JsonLd data={videoLd(shell.publicBaseUrl)} />
    <section className="two-salons__hero" aria-labelledby="two-salons-h1">
      <div className="two-salons__container">
        <div className="two-salons__hero-copy">
          <Eyebrow>For stylists who work in two places</Eyebrow>
          <h1 id="two-salons-h1">Work at two salons?<br />Give clients one link to book you.</h1>
          <p>Your page shows your work, services and prices. Each salon keeps its own days and hours, so clients only see times you’re really there.</p>
          <Link className="mova-site__button two-salons__hero-cta" to="/signup" data-discovery-placement="hero">Set up your booking page <Arrow /></Link>
        </div>
        <div className="two-salons__hero-grid">
          <DemoPlayer />
          <aside className="two-salons__benefits" aria-labelledby="two-salons-benefits-h">
            <h2 id="two-salons-benefits-h">One page for both salons</h2>
            <ul>
              <li><span><Check /></span>Add each salon with its own days and hours</li>
              <li><span><Check /></span>Share one link in your bio and at the chair</li>
              <li><span><Check /></span>Clients book the right place, at a time you’re open</li>
            </ul>
            <Link className="mova-site__button two-salons__benefit-cta" to="/signup" data-discovery-placement="hero">Set up your booking page <Arrow /></Link>
            <small>Free to start. Takes about 10 minutes.</small>
          </aside>
        </div>
      </div>
    </section>

    <section className="two-salons__section two-salons__one-link" aria-labelledby="two-salons-walk-h">
      <div className="two-salons__container">
        <div className="two-salons__head"><Eyebrow>One link, two salons</Eyebrow><h2 id="two-salons-walk-h">Tuesday books Marigold.<br />Friday books Halcyon.</h2></div>
        <Walkthrough />
        <details className="two-salons__transcript">
          <summary>Read the walkthrough as text</summary>
          <h3>How to book clients at two salons with one link</h3>
          <p>Share one Mova profile for both places. Clients choose a service and date; Mova shows the hours and available times for the salon where you work that day.</p>
          <ol>{steps.map(item => <li key={item.title}><strong>{item.title}.</strong> {item.detail}</li>)}</ol>
          <p className="two-salons__transcript-note">The example uses separate schedules for Marigold Salon and Halcyon Suites. Your own page uses the locations, services and booking rules you set.</p>
        </details>
      </div>
    </section>

    <section className="two-salons__section two-salons__rules" aria-labelledby="two-salons-rules-h">
      <div className="two-salons__container">
        <div className="two-salons__head"><Eyebrow>Every place you work</Eyebrow><h2 id="two-salons-rules-h">Each salon keeps its own rules.</h2></div>
        <div className="two-salons__rules-row">
          <SalonCard salon={salonRules[0]} />
          <div className="two-salons__shared-link"><span><LinkIcon />mova-beauty.co/a/jade-rivera</span><small>Clients use the same link for both</small></div>
          <SalonCard salon={salonRules[1]} />
        </div>
        <ul className="two-salons__chips" aria-label="Set for each salon">{['Days and hours', 'Instant booking or requests', 'Who collects payment', 'Deposits', 'Time between clients', 'How far ahead clients can book'].map(item => <li key={item}>{item}</li>)}</ul>
        <div className="two-salons__facts">
          <p><strong>Two locations on every plan.</strong> Free, Pro and AI + Growth all include unlimited locations, so adding your second salon costs nothing extra. <Link to="/pricing">See pricing</Link></p>
          <p><strong>Instant booking or requests.</strong> Where you run your own calendar, clients book instantly. Where the salon’s front desk keeps the book, clients send a request, and it isn’t confirmed until you confirm it.</p>
        </div>
      </div>
    </section>

    <section className="two-salons__section two-salons__page" aria-labelledby="two-salons-page-h">
      <div className="two-salons__container two-salons__page-grid">
        <div className="two-salons__page-copy">
          <Eyebrow>Your page</Eyebrow>
          <h2 id="two-salons-page-h">Your work and prices come with you.</h2>
          <p>Clients see your services, prices and looks in one place, whichever salon they book. Change a price or add a salon, and the link you’ve already shared shows it right away.</p>
          <ul className="two-salons__chips" aria-label="On your page"><li>Services and prices</li><li>Your looks</li><li>Both salons</li><li>Your link and QR code</li></ul>
        </div>
        <Phone className="two-salons__phone--page"><img className="is-on" src={`${MEDIA}/profile.webp`} srcSet={screenSet(`${MEDIA}/profile.webp`)} sizes="(max-width: 760px) 236px, 320px" decoding="async" alt="Jade Rivera’s page with her specialties, both salons and her services" width={780} height={1688} loading="lazy" /></Phone>
      </div>
    </section>

    <section className="two-salons__section two-salons__checklist-section">
      <div className="two-salons__container">
        <div className="two-salons__checklist" id="two-location-checklist">
          <div className="two-salons__checklist-head">
            <div><Eyebrow>Free printable resource</Eyebrow><h2>Two-location booking checklist</h2><p>Use this before sharing your booking link or opening a new salon day.</p></div>
            <button className="mova-site__button mova-site__button--secondary" type="button" onClick={() => window.print()}>Print checklist</button>
          </div>
          <ol>
            <li><strong>Label both places clearly.</strong> Use the salon or suite name clients recognize, and confirm each location’s address and directions.</li>
            <li><strong>Set days, hours and time zone for each location.</strong> Check split schedules, closed days and any different opening or closing times.</li>
            <li><strong>Choose which services are offered at each place.</strong> Verify each service’s price, duration and deposit for that location.</li>
            <li><strong>Review booking rules.</strong> Confirm buffers, how far ahead clients can book, and whether each location books instantly or requires your approval.</li>
            <li><strong>Preview the booking flow on a phone.</strong> Pick dates for both salon schedules and make sure the right location and times appear.</li>
            <li><strong>Check address privacy and confirmations.</strong> Make sure the public page reveals only the address details you intend, and the appointment confirmation gives the client the correct location information.</li>
            <li><strong>Place a test booking for each location.</strong> Check that the appointment, confirmation and calendar entry all name the right salon and time.</li>
          </ol>
          <p className="two-salons__checklist-foot">A quick final check: if a client books on Tuesday, will they know exactly which salon to visit?</p>
        </div>
      </div>
    </section>

    <section className="two-salons__closing" aria-labelledby="two-salons-closing-h">
      <div className="two-salons__container">
        <div><h2 id="two-salons-closing-h">One link for every salon you work at.</h2><p>Free to start. Takes about 10 minutes.</p></div>
        <Link className="mova-site__button two-salons__ivory-button" to="/signup" data-discovery-placement="footer">Set up your booking page <Arrow /></Link>
      </div>
    </section>
  </main>;
}
