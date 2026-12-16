import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { MetaFunction } from 'react-router';
import { Eyebrow } from './parts';
import { shellFromMatches, socialMeta } from './seo';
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

const steps = [
  { title: 'They open your link', detail: 'Your page lists both salons, your services and your prices.', tag: 'mova-beauty.co/a/jade-rivera', mode: 'profile' },
  { title: 'Tuesday shows Marigold', detail: "Tuesday to Thursday, clients only see Marigold Salon's hours, 10 to 6.", tag: 'Marigold Salon · Tue–Thu · 10–6', mode: 'tuesday' },
  { title: 'Friday shows Halcyon', detail: 'Friday and Saturday, the same link shows Halcyon Suites, 9 to 3.', tag: 'Halcyon Suites · Fri–Sat · 9–3', mode: 'friday' },
  { title: 'Booked at the right place', detail: 'The confirmation names the salon, the day and the time.', tag: 'Booked · Fri 10:00 AM · Halcyon Suites', mode: 'booked' },
] as const;

function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

function DemoPlayer() {
  const [playing, setPlaying] = useState(false);
  const [mobile, setMobile] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const tracked = useRef(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 700px)');
    const update = () => setMobile(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const play = async () => {
    setPlaying(true);
    requestAnimationFrame(() => { void video.current?.play().catch(() => setPlaying(false)); });
  };
  return <div className="two-salons__demo">
    {playing ? <video ref={video} className="two-salons__demo-video" src={mobile ? '/media/mova-two-salons-1x1.mp4' : '/media/mova-two-salons-16x9.mp4'} controls playsInline preload="metadata" onPlay={() => {
      if (!tracked.current) { tracked.current = true; trackDiscoveryDemoPlay('/two-salons'); }
    }} onEnded={() => { tracked.current = false; setPlaying(false); }}>
      Your browser does not support embedded video.
    </video> : <>
      <div className="two-salons__demo-link">↗ &nbsp;mova-beauty.co/a/jade-rivera</div>
      <PhoneMock mode="profile" compact />
      <button className="two-salons__play" type="button" aria-label="Play the two-salon walkthrough" onClick={play}><span aria-hidden="true">▶</span></button>
      <button className="two-salons__demo-label" type="button" onClick={play}>Watch the two-salon walkthrough</button>
    </>}
  </div>;
}

function PhoneMock({ mode, compact = false }: { mode: typeof steps[number]['mode']; compact?: boolean }) {
  return <div className={`two-salons__phone${compact ? ' two-salons__phone--compact' : ''}`} aria-label="Example Mova booking page">
    <div className="two-salons__phone-screen">
      <div className="two-salons__phone-cover"><span>m</span><i /></div>
      <div className="two-salons__phone-content">
        {mode === 'booked' ? <><small className="two-salons__confirmed">✓ Confirmed</small><h3>You're booked with Jade Rivera</h3><p>Friday, Jan 22 at 10:00 AM</p><p>Halcyon Suites</p></> : <>
          <div className="two-salons__avatar">JR</div><h3>Jade Rivera</h3><small>Silk press · Color · Cuts</small>
          <p>Tuesday to Thursday at Marigold Salon. Friday and Saturday at Halcyon Suites.</p>
          {mode !== 'profile' && <><strong className="two-salons__salon-name">{mode === 'tuesday' ? 'Marigold Salon' : 'Halcyon Suites'}</strong><div className="two-salons__day-row">{(mode === 'tuesday' ? ['Tue 19', 'Wed 20', 'Thu 21'] : ['Fri 22', 'Sat 23']).map(day => <span key={day}>{day}</span>)}</div><div className="two-salons__time-row"><span>{mode === 'tuesday' ? '10:00 AM' : '9:00 AM'}</span><span>10:30 AM</span><span>11:00 AM</span></div></>}
          <div className="two-salons__service"><b>Silk press</b><b>$95</b><small>1 hr 30 min · No deposit</small></div>
          <div className="two-salons__service"><b>Cut &amp; style</b><b>$70</b></div>
        </>}
      </div>
      <div className="two-salons__phone-book">{mode === 'booked' ? 'Change appointment' : 'Book an appointment'}</div>
    </div>
  </div>;
}

function Walkthrough() {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [touched, setTouched] = useState(false);
  const reduced = useReducedMotion();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 700px)');
    const update = () => setMobile(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    window.clearInterval(timer.current);
    if (reduced || paused || (mobile && touched)) return;
    timer.current = window.setInterval(() => setStep(current => mobile ? (current === 1 ? 2 : 1) : (current + 1) % steps.length), mobile ? 4000 : 5000);
    return () => window.clearInterval(timer.current);
  }, [reduced, paused, mobile, touched]);
  const select = (index: number) => { setStep(index); setTouched(true); window.clearInterval(timer.current); };
  const selectedStep = mobile ? (step === 2 ? 2 : 1) : step;
  const activeStep = steps[selectedStep]!;
  return <div className="two-salons__walkthrough" onMouseEnter={() => !mobile && setPaused(true)} onMouseLeave={() => setPaused(false)}>
    {mobile ? <div className="two-salons__salon-tabs" aria-label="Choose example salon day">
      {[1, 2].map(index => <button key={index} type="button" aria-pressed={selectedStep === index} onClick={() => select(index)}><i />{index === 1 ? 'Tuesday · Marigold' : 'Friday · Halcyon'}</button>)}
    </div> : <>
      <ol className="two-salons__steps" aria-label="Booking walkthrough steps">
        {steps.map((item, index) => <li key={item.title} data-active={step === index}>
          <button type="button" onClick={() => select(index)} aria-current={step === index ? 'step' : undefined}>
            <span>{index + 1}</span><span><strong>{item.title}</strong><small>{item.detail}</small></span>
          </button>
          {!reduced && <div className="two-salons__progress" aria-hidden="true"><span data-running={step === index && !paused} key={`${step}-${index}-${paused}`} style={{ animationDuration: '5s' }} /></div>}
        </li>)}
      </ol>
      <div className="two-salons__walk-controls"><button type="button" aria-label="Previous step" onClick={() => select((step + steps.length - 1) % steps.length)}>‹</button><button type="button" aria-label={paused ? 'Play walkthrough' : 'Pause walkthrough'} onClick={() => { setPaused(value => !value); setTouched(true); }}>{paused ? '▶' : 'Ⅱ'}</button><button type="button" aria-label="Next step" onClick={() => select((step + 1) % steps.length)}>›</button><span>{step + 1} of 4</span></div>
    </>}
    <div className="two-salons__walk-phone" key={selectedStep}>
      <span className="two-salons__walk-tag">● &nbsp;{activeStep.tag}</span>
      <PhoneMock mode={activeStep.mode} />
      {mobile && <p className="two-salons__walk-caption"><i /> <strong>{activeStep.title}</strong><br />{activeStep.detail}</p>}
    </div>
  </div>;
}

const salonRules = [
  { name: 'Marigold Salon', color: 'sage', days: 'Tuesday to Thursday', hours: '10 AM to 6 PM' },
  { name: 'Halcyon Suites', color: 'forest', days: 'Friday and Saturday', hours: '9 AM to 3 PM' },
];
const marigoldSalon = salonRules[0]!;
const halcyonSalon = salonRules[1]!;

export default function TwoSalonsPage() {
  return <main className="two-salons">
    <section className="two-salons__hero">
      <div className="two-salons__container">
        <div className="two-salons__hero-copy">
          <Eyebrow>For stylists who work in two places</Eyebrow>
          <h1>Work at two salons?<br />Give clients one link to book you.</h1>
          <p>Your page shows your work, services and prices. Each salon keeps its own days and hours, so clients only see times you're really there.</p>
          <Link className="mova-site__button two-salons__hero-cta" to="/signup" data-discovery-placement="hero">Set up your booking page <span aria-hidden="true">→</span></Link>
        </div>
        <div className="two-salons__hero-grid">
          <div><DemoPlayer /><p className="two-salons__caption">Two-salon booking walkthrough · Transcript below</p></div>
          <aside className="two-salons__benefits"><h2>One page for both salons</h2><ul>
            <li><span>✓</span>Add each salon with its own days and hours</li>
            <li><span>✓</span>Share one link in your bio and at the chair</li>
            <li><span>✓</span>Clients book the right place, at a time you're open</li>
          </ul><Link className="mova-site__button two-salons__benefit-cta" to="/signup" data-discovery-placement="hero">Set up your booking page <span aria-hidden="true">→</span></Link><small>Free to start. Takes about 10 minutes.</small></aside>
        </div>
      </div>
    </section>

    <section className="two-salons__section two-salons__one-link">
      <div className="two-salons__container">
        <Eyebrow>One link, two salons</Eyebrow><h2>Tuesday books Marigold.<br />Friday books Halcyon.</h2>
        <Walkthrough />
        <div className="two-salons__transcript">
          <Eyebrow>Walkthrough transcript</Eyebrow>
          <h3>How to book clients at two salons with one link</h3>
          <p>Share one Mova profile for both places. Clients choose a service and date; Mova shows the hours and available times for the salon where you work that day.</p>
          <ol>
            {steps.map((item) => <li key={item.title}><strong>{item.title}.</strong> {item.detail}</li>)}
          </ol>
          <p className="two-salons__transcript-note">The example uses separate schedules for Marigold Salon and Halcyon Suites. Your own page uses the locations, services and booking rules you set.</p>
        </div>
      </div>
    </section>

    <section className="two-salons__section two-salons__rules">
      <div className="two-salons__container"><Eyebrow>Every place you work</Eyebrow><h2>Each salon keeps its own rules.</h2>
        <div className="two-salons__rules-row">
          <SalonCard salon={marigoldSalon} />
          <div className="two-salons__shared-link"><span>↗ &nbsp;mova-beauty.co/a/jade-rivera</span><small>Clients use the same link for both</small></div>
          <SalonCard salon={halcyonSalon} />
        </div>
        <div className="two-salons__chips">{['Days and hours', 'Instant booking or requests', 'Who collects payment', 'Deposits', 'Time between clients', 'How far ahead clients can book'].map(item => <span key={item}>{item}</span>)}</div>
      </div>
    </section>

    <section className="two-salons__section two-salons__page">
      <div className="two-salons__container two-salons__page-grid"><div><Eyebrow>Your page</Eyebrow><h2>Your work and prices come with you.</h2><p>Clients see your services, prices and looks in one place, whichever salon they book. Change a price or add a salon, and the link you've already shared shows it right away.</p><div className="two-salons__chips"><span>Services and prices</span><span>Your looks</span><span>Both salons</span><span>Your link and QR code</span></div></div><PhoneMock mode="profile" /></div>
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

    <section className="two-salons__closing"><div className="two-salons__container"><div><h2>One link for every salon you work at.</h2><p>Free to start. Takes about 10 minutes.</p></div><Link className="mova-site__button mova-site__button--secondary" to="/signup" data-discovery-placement="footer">Set up your booking page <span aria-hidden="true">→</span></Link></div></section>
  </main>;
}

function SalonCard({ salon }: { salon: typeof salonRules[number] }) {
  return <article className="two-salons__salon-card"><h3><i data-color={salon.color} />{salon.name}</h3><dl><div><dt>Days</dt><dd>{salon.days}</dd></div><div><dt>Hours</dt><dd>{salon.hours}</dd></div></dl></article>;
}
