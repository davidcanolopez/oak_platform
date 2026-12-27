import { NextResponse } from "next/server";
import { executeGetMyProfileRoute, executeUpdateMyProfileRoute } from "@/modules/athlete";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const result = await executeGetMyProfileRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}

export async function PUT(request: Request): Promise<NextResponse> {
  const result = await executeUpdateMyProfileRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
