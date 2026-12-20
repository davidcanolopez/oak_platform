import { NextResponse } from "next/server";
import { executeCatalogEventDetailRoute } from "@/modules/catalog";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ eventSlug: string }> },
): Promise<NextResponse> {
  const { eventSlug } = await context.params;
  const result = await executeCatalogEventDetailRoute(request, eventSlug);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
