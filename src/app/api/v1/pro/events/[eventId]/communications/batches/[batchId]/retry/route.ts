import { NextResponse } from "next/server";
import { executeRetryBriefingBatchRoute } from "@/modules/communications";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ eventId: string; batchId: string }> },
): Promise<NextResponse> {
  const { eventId, batchId } = await context.params;
  const result = await executeRetryBriefingBatchRoute(request, eventId, batchId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
