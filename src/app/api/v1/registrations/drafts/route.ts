import { NextResponse } from "next/server";
import { executeStartRegistrationDraftRoute } from "@/modules/registration";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeStartRegistrationDraftRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
