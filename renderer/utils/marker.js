export const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };

// Display group ordering: regular(0) → supplement(2) → outside-contract(1)
export const MARKER_GROUP_ORDER = { 0: 0, 2: 1, 1: 2 };

export function getMarkerGroupOrder(isSupplement) {
  return MARKER_GROUP_ORDER[isSupplement] ?? 0;
}

export function getItemMarkerInfo(isSupplement) {
  if (isSupplement === 1) return { prefix: '外:', textColor: '#1565c0', bgColor: '#e3f2fd' };
  if (isSupplement === 2) return { prefix: '补:', textColor: '#f57f17', bgColor: '#fffde7' };
  return { prefix: '', textColor: '', bgColor: '' };
}

export function getItemDisplayName(item) {
  const info = getItemMarkerInfo(item.is_supplement);
  return info.prefix ? info.prefix + (item.name || item.category || '') : (item.name || item.category || '');
}
