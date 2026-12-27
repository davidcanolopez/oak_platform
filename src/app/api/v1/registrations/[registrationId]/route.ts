import { NextResponse } from "next/server";
import { executeGetRegistrationDetailRoute } from "@/modules/registration";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ registrationId: string }> },
): Promise<NextResponse> {
  const { registrationId } = await context.params;
  const result = await executeGetRegistrationDetailRoute(request, registrationId);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
