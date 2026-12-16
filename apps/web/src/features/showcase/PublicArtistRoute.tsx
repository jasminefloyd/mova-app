import { isRouteErrorResponse, useLoaderData, useRevalidator, useRouteError } from 'react-router';
import type { LoaderFunctionArgs, MetaFunction } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PUBLIC_PROFILE_LOCALE as locale } from '../../app/locale';
import { ErrorState } from '../../components';
import { PublicArtistPage } from './PublicArtistPage';
import type { PublicArtist } from './PublicArtistPage';
import { profileSearchCopy } from './profile-search';
import { artistSchema } from './artist-schema';
import { JsonLd } from '../website/parts';

export async function loader({ params }: LoaderFunctionArgs) {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  const supabaseUrl = env?.SUPABASE_URL ?? env?.VITE_SUPABASE_URL;
  const anonKey = env?.SUPABASE_ANON_KEY ?? env?.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey || !params.handle) throw new Response('Public artist service is not configured', { status: 503 });
  const publicBaseUrl = ((env?.PUBLIC_BASE_URL) || 'https://mova-beauty.co').replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/public-artist`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ handle: params.handle, tab: 'looks', locale }),
    });
  } catch {
    throw new Response('Public artist service is unavailable', { status: 503 });
  }
  if (response.status === 404) throw new Response('Artist not found', { status: 404 });
  if (!response.ok) throw new Response('Public artist service is unavailable', { status: 503 });
  let envelope: { data?: PublicArtist };
  try {
    envelope = await response.json() as { data?: PublicArtist };
  } catch {
    throw new Response('Public artist service is unavailable', { status: 503 });
  }
  if (!envelope.data) throw new Response('Public artist service is unavailable', { status: 503 });
  const artist = envelope.data;
  const locations = artist.locations.map(({ address, ...location }) => ({
    ...location,
    ...(address ? { address: { city: address.city ?? null, state: address.state ?? null } } : {}),
  }));
  return { artist: { ...artist, locations }, publicBaseUrl };
}

export function ErrorBoundary() {
  const { t } = useTranslation('common', { lng: locale });
  const error = useRouteError();
  const revalidator = useRevalidator();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return <main className="mova-page">
    <ErrorState
      title={notFound ? t('identity.artistUnavailable') : t('showcase.loadError')}
      detail={notFound ? t('identity.artistUnavailableDetail') : undefined}
      retryLabel={notFound ? t('identity.retry') : t('showcase.retry')}
      onRetry={() => void revalidator.revalidate()}
    />
  </main>;
}

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data?.artist) return [{ title: 'Mova Beauty Stylist Page' }];
  const artist = data.artist;
  const { title, description } = profileSearchCopy(artist.profile);
  const canonical = `${data.publicBaseUrl}/a/${encodeURIComponent(artist.profile.handle)}`;
  return [
    { title },
    { name: 'description', content: description },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: canonical },
    { property: 'og:type', content: 'profile' },
    ...(artist.profile.cover_source === 'unsplash' && artist.profile.cover_image_url
      ? [{ property: 'og:image', content: artist.profile.cover_image_url }]
      : artist.profile.photo_urls.cover?.['512']
        ? [{ property: 'og:image', content: artist.profile.photo_urls.cover['512'] }]
        : artist.profile.photo_urls.profile?.['512'] ? [{ property: 'og:image', content: artist.profile.photo_urls.profile['512'] }] : []),
    ...(!artist.profile.search_index_enabled ? [{ name: 'robots', content: 'noindex,follow' }] : []),
    { tagName: 'link', rel: 'canonical', href: canonical },
  ];
};

export default function Route() {
  const { artist, publicBaseUrl } = useLoaderData<typeof loader>();
  return <>
    <JsonLd data={artistSchema({ artist, publicBaseUrl, locale })} />
    <PublicArtistPage initialArtist={artist} />
  </>;
}
