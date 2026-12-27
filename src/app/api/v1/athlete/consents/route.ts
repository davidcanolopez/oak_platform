import { NextResponse } from "next/server";
import { executeListMyConsentsRoute, executeRecordMyConsentRoute } from "@/modules/athlete";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const result = await executeListMyConsentsRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeRecordMyConsentRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
