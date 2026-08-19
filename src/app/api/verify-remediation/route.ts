import { NextResponse } from 'next/server';
import { withDbSession } from '@/lib/db';
import { getVerifyRemediation } from '@/query/actions';

export async function POST() {
  const result = await withDbSession((session) => getVerifyRemediation(session));
  return NextResponse.json(result);
}
