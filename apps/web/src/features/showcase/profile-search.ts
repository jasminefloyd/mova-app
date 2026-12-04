export const SEARCH_TITLE_LIMIT = 70;
export const SEARCH_DESCRIPTION_LIMIT = 160;

export function profileSearchCopy(profile: {
  display_name: string;
  specialties: string[];
  bio: string;
  search_title?: string;
  search_description?: string;
}) {
  const name = profile.display_name.trim();
  const specialty = profile.specialties[0]?.trim();
  const title = [name, specialty || 'Independent hairstylist'].filter(Boolean).join(' | ');
  const description = profile.bio.trim() || [
    name ? `Book with ${name}.` : 'Book with this hairstylist.',
    profile.specialties.length ? `Specialties include ${profile.specialties.join(', ')}.` : 'Browse services and available appointments.',
  ].join(' ');
  const limit = (value: string, max: number) => {
    const characters = Array.from(value.replace(/\s+/g, ' ').trim());
    return characters.length > max ? characters.slice(0, max - 1).join('').trimEnd() + '…' : characters.join('');
  };
  return {
    title: profile.search_title?.trim() || limit(title, SEARCH_TITLE_LIMIT),
    description: profile.search_description?.trim() || limit(description, SEARCH_DESCRIPTION_LIMIT),
  };
}
