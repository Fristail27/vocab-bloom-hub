/** Includes the search on Managing and the edits tab on History. */
export const usesDictionary = (path: string) =>
  /^\/[^/]+\/(?:statistics\/(?:common|translations|issues)|managing(?:\/(?:add-word|edit-word\/[^/]+|bulk-request))?|suggestions|history)\/?$/.test(
    path,
  );

export const datasetHref = (href: string, name?: string) => {
  const [path, search] = href.split('?');
  if (!name || !usesDictionary(path)) return href;
  const query = new URLSearchParams(search);
  query.set('dataset', name);
  return path + '?' + query;
};

/** A local word ID cannot be carried across dictionaries. */
export function switchDataset(path: string, search: string, name: string) {
  const query = new URLSearchParams(search);
  if (path.includes('/managing/edit-word/')) {
    if (!query.has('category')) return datasetHref(path.split('/edit-word/')[0], name);
    path = path.split('/managing/')[0] + '/statistics/issues';
  }
  query.set('dataset', name);
  if (query.has('page')) query.set('page', '1');
  return path + '?' + query;
}
