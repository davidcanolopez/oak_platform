import { NextResponse } from "next/server";
import { executeOrganizationRoute, listOrganizationMembers } from "@/modules/organization";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<NextResponse> {
  const { organizationId } = await context.params;
  const result = await executeOrganizationRoute(request, {
    requireSameOrigin: false,
    parseJsonBody: false,
    successStatus: 200,
    run: (ctx) => {
      const url = new URL(request.url);
      const rawQuery: Record<string, string> = {};
      const pagina = url.searchParams.get("pagina");
      const pageSize = url.searchParams.get("pageSize");
      if (pagina !== null) {
        rawQuery.pagina = pagina;
      }
      if (pageSize !== null) {
        rawQuery.pageSize = pageSize;
      }
      return listOrganizationMembers(organizationId, rawQuery, ctx);
    },
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
