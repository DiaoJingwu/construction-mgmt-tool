export const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };

export function getItemMarkerInfo(isSupplement) {
  if (isSupplement === 1) return { prefix: '外:', textColor: '#1565c0', bgColor: '#e3f2fd' };
  if (isSupplement === 2) return { prefix: '补:', textColor: '#f57f17', bgColor: '#fffde7' };
  return { prefix: '', textColor: '', bgColor: '' };
}

export function getItemDisplayName(item) {
  const info = getItemMarkerInfo(item.is_supplement);
  return info.prefix ? info.prefix + (item.name || item.category || '') : (item.name || item.category || '');
}
