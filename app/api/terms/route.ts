// app/api/terms/route.ts
//
// GET /api/terms -> [{ code, description, viewOnly }]
// Proxies Banner getTerms. "(View Only)" terms are flagged viewOnly:true but
// still returned. Cached ~1 day.

import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getTerms } from '@/lib/banner';
import { getCourseDataDb, SECTIONS_COLLECTION } from '@/lib/mongodb';

const SEASONS: Record<string, string> = { '01': 'Spring', '05': 'Summer', '09': 'Fall' };

// Terms already synced into Mongo, newest first, for when Banner is down.
async function mongoTerms(): Promise<TermResponse[]> {
  const db = await getCourseDataDb();
  const raw = (await db.collection(SECTIONS_COLLECTION).distinct('term')) as Array<string | number>;
  return raw
    .map((t) => String(t))
    .filter((t) => /^\d{6}$/.test(t))
    .sort((a, b) => b.localeCompare(a))
    .map((code) => ({
      code,
      description: `${SEASONS[code.slice(4)] ?? 'Term'} ${code.slice(0, 4)}`,
      viewOnly: false,
    }));
}

export const runtime = 'nodejs';
export const revalidate = 86400; // 1 day

interface TermResponse {
  code: string;
  description: string;
  viewOnly: boolean;
}

const loadTerms = unstable_cache(
  async (): Promise<TermResponse[]> => {
    const terms = await getTerms();
    return terms.map((t) => {
      const viewOnly = /\(view only\)/i.test(t.description);
      return {
        code: t.code,
        description: t.description.replace(/\s*\(view only\)\s*/i, '').trim(),
        viewOnly,
      };
    });
  },
  ['banner-terms'],
  { revalidate: 86400, tags: ['terms'] }
);

export async function GET() {
  try {
    const terms = await loadTerms();
    return NextResponse.json(terms);
  } catch (error) {
    console.error('Error fetching terms:', error);
    try {
      const fallback = await mongoTerms();
      if (fallback.length) return NextResponse.json(fallback);
    } catch (e) {
      console.error('Mongo terms fallback failed:', e);
    }
    return NextResponse.json(
      { error: 'Failed to fetch terms' },
      { status: 502 }
    );
  }
}
