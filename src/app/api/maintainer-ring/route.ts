import { NextRequest, NextResponse } from 'next/server';
import { withDbSession } from '@/lib/db';
import { getMaintainerRing } from '@/query/actions';

export async function GET(req: NextRequest) {
  const handle = req.nextUrl.searchParams.get('handle') ?? undefined;
  const result = await withDbSession((session) => getMaintainerRing(session, handle));
  return NextResponse.json(result);
}
