import { NextRequest, NextResponse } from 'next/server';
import { withDbSession } from '@/lib/db';
import { getTyposquatScan } from '@/query/actions';

export async function GET(req: NextRequest) {
  const packageName = req.nextUrl.searchParams.get('packageName') ?? undefined;
  const result = await withDbSession((session) => getTyposquatScan(session, packageName));
  return NextResponse.json(result);
}
