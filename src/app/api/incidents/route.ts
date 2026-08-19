import { NextResponse } from 'next/server';
import { withDbSession } from '@/lib/db';
import { findCompromisedVersions } from '@/query/discover';
import { INCIDENT_WINDOW } from '@/ingest/synthetic';

export async function GET() {
  const incidents = await withDbSession((session) => findCompromisedVersions(session));
  return NextResponse.json({ incidents, incidentWindow: INCIDENT_WINDOW });
}
