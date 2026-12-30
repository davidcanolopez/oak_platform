import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/organizer-ops", () => ({
  executeExportEventParticipantsCsvRoute: vi.fn(async () => ({
    kind: "csv" as const,
    status: 200 as const,
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("codigo_inscripcion\r\n"));
        controller.close();
      },
    }),
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="participantes-demo.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Cookie",
      "x-correlation-id": "d5080000-0000-4000-8000-000000000009",
      "x-oak-correlation-id": "d5080000-0000-4000-8000-000000000009",
    },
  })),
}));

import { GET } from "@/app/api/v1/pro/events/[eventId]/participants/export.csv/route";

describe("participants export.csv route handler CSV stream branch", () => {
  it("streams CSV NextResponse with exact headers", async () => {
    const res = await GET(
      new Request(
        "http://localhost:3000/api/v1/pro/events/40000000-0000-4000-8000-000000000001/participants/export.csv",
      ),
      { params: Promise.resolve({ eventId: "40000000-0000-4000-8000-000000000001" }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="participantes-demo.csv"',
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("vary")).toBe("Cookie");
    expect(res.headers.get("x-correlation-id")).toBe("d5080000-0000-4000-8000-000000000009");
    expect(await res.text()).toBe("codigo_inscripcion\r\n");
  });
});
