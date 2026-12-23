import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { resolvePublicSearch } from '../../services/publicSearch';

/**
 * /search?q=…, kept for old links and bookmarks. A transaction hash, an address or a block number opens its own page.
 * Anything else goes to the search box on /explore, which shows the query and says what can be searched.
 */
export default function PublicReadOnlySearch() {
  const [params] = useSearchParams();
  const result = resolvePublicSearch(params.get('q') ?? '');
  if (result.kind === 'found') return <Navigate to={result.path} replace />;
  const search = new URLSearchParams(params);
  if (!search.has('q')) search.set('q', '');
  return <Navigate to={{ pathname: '/explore', search: search.toString() }} replace />;
}
