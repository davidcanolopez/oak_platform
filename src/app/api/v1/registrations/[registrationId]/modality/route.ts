import { NextResponse } from "next/server";
import { executeUpdateDraftModalityRoute } from "@/modules/registration";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ registrationId: string }> },
): Promise<NextResponse> {
  const { registrationId } = await context.params;
  const result = await executeUpdateDraftModalityRoute(request, registrationId);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
