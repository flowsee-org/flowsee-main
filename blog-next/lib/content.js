import { cache } from 'react';
import { notFound } from 'next/navigation';
import { listingQuery } from './blog.mjs';

// Read-only Laravel data, revalidated every 60 seconds: Studio publications appear within a minute
// without rebuilding Next.js, and repeated visitors are served from the Next.js data cache.
export const FEED_REVALIDATE_SECONDS = 60;

export const getListing = cache(async (category, page) => {
  const origin = process.env.FLOWSEE_CONTENT_ORIGIN || 'https://flowsee.ir';
  const response = await fetch(`${origin}/api/blog${listingQuery(category, page)}`, {
    next: { revalidate: FEED_REVALIDATE_SECONDS },
    headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('Blog content is temporarily unavailable.');
  return response.json();
});
