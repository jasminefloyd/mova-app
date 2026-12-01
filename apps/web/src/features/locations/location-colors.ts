export const locationColors = [
  'hunter', 'peach', 'teal', 'sage', 'clay', 'ochre', 'slateBlue', 'plum',
] as const;

export function locationColorIndex(index: number | null | undefined) {
  if (index == null || !Number.isInteger(index) || index < 0) return 0;
  // Older location records can use indices above the current palette.
  return index < locationColors.length ? index : index % 2;
}
