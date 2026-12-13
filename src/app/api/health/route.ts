import { NextResponse } from "next/server";
import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";

export const dynamic = "force-dynamic";

export async function GET(request?: Request): Promise<NextResponse> {
  const correlationId = resolveCorrelationId(request?.headers);
  const timestampUtc = new Date().toISOString();

  emitStructuredLog({
    level: "info",
    event: "health.check.ok",
    correlationId,
    timestampUtc,
    metadataSafe: {
      route: "/api/health",
      method: "GET",
      statusCode: 200,
    },
  });

  return NextResponse.json(
    {
      status: "ok",
      service: "oak",
      timestampUtc,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        [CORRELATION_ID_HEADER]: correlationId,
        [CORRELATION_ID_ALIAS_HEADER]: correlationId,
      },
    },
  );
}
