import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../lib/logger';

export function ServiceWorkerUpdateNotice({ hasTabBar = false }: { hasTabBar?: boolean }) {
  const { t } = useTranslation();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [updateServiceWorker, setUpdateServiceWorker] = useState<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    let mounted = true;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (!mounted) return;
        const update = registerSW({ immediate: true, onNeedRefresh: () => setNeedsRefresh(true) });
        setUpdateServiceWorker(() => update);
      })
      .catch(() => logger.error('pwa.register'));

    return () => {
      mounted = false;
    };
  }, []);

  if (!needsRefresh) return null;

  return (
    <aside role="status" className={hasTabBar ? 'mova-toast mova-update-notice is-above-tabs' : 'mova-toast mova-update-notice'}>
      <span>{t('update.ready')}</span>
      <button type="button" onClick={() => void updateServiceWorker?.(true)}>
        {t('update.apply')}
      </button>
    </aside>
  );
}
