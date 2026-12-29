import { NextResponse } from "next/server";
import { executeInitiateCheckoutRoute } from "@/modules/payments";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ registrationId: string }> },
): Promise<NextResponse> {
  const { registrationId } = await context.params;
  const result = await executeInitiateCheckoutRoute(request, registrationId);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
