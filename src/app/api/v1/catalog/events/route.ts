import { NextResponse } from "next/server";
import { executeCatalogSearchRoute } from "@/modules/catalog";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const result = await executeCatalogSearchRoute(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
