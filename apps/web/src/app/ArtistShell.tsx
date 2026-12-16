import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TabBar } from '../components';
import { createArtistQueryClient } from '../lib/query-client';
import { ARTIST_LOCALE_KEY } from './locale';
import { ShellFrame } from './ShellFrame';
import { operatorUrl } from './operator-url';
import { PlanProvider, usePlan } from '../features/billing/PlanProvider';
import { signupOfferDestination, takeSignupOffer } from '../features/billing/signup-offer';
import { HelpProvider } from '../features/help/HelpProvider';

export function ArtistShell() {
  const [queryClient] = useState(createArtistQueryClient);
  const location = useLocation();
  const navigate = useNavigate();
  const { businessId = '' } = useParams();
  const { t } = useTranslation();
  const basePath = `/${encodeURIComponent(businessId)}`;
  const homePath = operatorUrl(businessId,'');
  const reviewsPath = operatorUrl(businessId, 'reports/reputation');
  const tabs = [homePath,...['calendar','clients'].map((path) => operatorUrl(businessId,path)),reviewsPath,operatorUrl(businessId,'reports')];
  const isTabRoot = tabs.includes(location.pathname);
  const active = location.pathname === basePath || location.pathname === `${basePath}/` ? homePath : location.pathname;
  return <ShellFrame queryClient={queryClient} localeStorageKey={ARTIST_LOCALE_KEY} showBrandHeader={false} hasTabBar={isTabRoot}><PlanProvider>
    <SignupPlanDestination businessId={businessId} />
    <HelpProvider>
    <div className={isTabRoot ? 'mova-artist-view has-tab-bar' : 'mova-artist-view'}>
      <Outlet />
      {isTabRoot && <TabBar basePath={basePath} homePath={homePath} active={active} onNavigate={(path) => navigate(path)} labels={{
        home: t('navigation.home'), calendar: t('navigation.calendar'), clients: t('navigation.clients'),
        reviews: t('navigation.reviews'), reports: t('navigation.reports'),
      }} ariaLabel={t('navigation.ariaLabel')} />}
    </div>
    </HelpProvider>
  </PlanProvider></ShellFrame>;
}

/** Resolve a verified signup preference when the stylist reaches their workspace. */
function SignupPlanDestination({ businessId }: { businessId: string }) {
  const { summary, client, businessId: resolvedBusinessId } = usePlan();
  const navigate = useNavigate();
  useEffect(() => {
    if (!client || !resolvedBusinessId || !summary) return;
    let cancelled = false;
    void client.auth.getSession().then(({ data: { session } }) => {
      if (cancelled || !session) return;
      const offer = takeSignupOffer(session.user.id);
      if (summary.current_plan.plan_key !== 'free') return;
      const destination = signupOfferDestination(offer, summary.trial?.should_offer === true);
      if (destination) navigate(operatorUrl(businessId, destination), { replace: true });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [businessId, client, navigate, resolvedBusinessId, summary]);
  return null;
}
