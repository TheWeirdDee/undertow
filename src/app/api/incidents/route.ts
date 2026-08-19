import { NextResponse } from 'next/server';
import { withDbSession } from '@/lib/db';
import { findCompromisedVersions } from '@/query/discover';

export async function GET() {
  const incidents = await withDbSession((session) => findCompromisedVersions(session));
  return NextResponse.json({ incidents });
}
