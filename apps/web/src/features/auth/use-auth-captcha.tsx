import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HCaptcha } from '../../components/HCaptcha';
import { publicEnv } from '../../lib/env';

export function useAuthCaptcha() {
  const { i18n } = useTranslation();
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const handleLoadError = useCallback(() => setLoadFailed(true), []);
  const siteKey = publicEnv.VITE_AUTH_HCAPTCHA_SITE_KEY ?? null;
  const spanish = i18n.resolvedLanguage?.startsWith('es');

  function reset() {
    setToken(null);
    setResetKey((key) => key + 1);
  }

  return {
    ready: !siteKey || Boolean(token),
    token: token ?? undefined,
    reset,
    challenge: siteKey ? (
      <>
        <HCaptcha key={resetKey} siteKey={siteKey} locale={i18n.resolvedLanguage ?? 'en-US'} onToken={setToken} onLoadError={handleLoadError} />
        {loadFailed && <button type="button" onClick={() => { setLoadFailed(false); reset(); }}>
          {spanish ? 'Volver a cargar la verificación' : 'Reload security check'}
        </button>}
      </>
    ) : null,
  };
}
