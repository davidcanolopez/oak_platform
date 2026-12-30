import { NextResponse } from "next/server";
import { executeStripeWebhookRoute } from "@/modules/payments";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeStripeWebhookRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
