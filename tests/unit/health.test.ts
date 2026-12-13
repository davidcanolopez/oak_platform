import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  isValidCorrelationId,
} from "@/modules/audit-observability";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("returns minimal ok JSON without PII or secrets", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const correlationId = response.headers.get(CORRELATION_ID_HEADER);
    expect(isValidCorrelationId(correlationId)).toBe(true);
    expect(response.headers.get(CORRELATION_ID_ALIAS_HEADER)).toBe(correlationId);

    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["service", "status", "timestampUtc"]);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("oak");
    expect(typeof body.timestampUtc).toBe("string");
    expect(Number.isNaN(Date.parse(String(body.timestampUtc)))).toBe(false);

    const serialized = JSON.stringify(body).toLowerCase();
    for (const forbiddenKey of [
      "email",
      "password",
      "token",
      "secret",
      "database",
      "stripe",
      "supabase",
      "cookie",
    ]) {
      expect(serialized).not.toContain(forbiddenKey);
    }
  });

  it("propagates valid x-oak-correlation-id and emits structured JSON log without PII", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const incomingId = "A0000000-0000-4000-8000-000000000201";
    const request = new Request("http://127.0.0.1:3000/api/health", {
      headers: {
        [CORRELATION_ID_HEADER]: incomingId,
      },
    });

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get(CORRELATION_ID_HEADER)).toBe(incomingId.toLowerCase());
    expect(response.headers.get(CORRELATION_ID_ALIAS_HEADER)).toBe(incomingId.toLowerCase());

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const writtenChunk = String(stdoutSpy.mock.calls[0]?.[0] ?? "").trim();
    const parsedLog = JSON.parse(writtenChunk) as Record<string, unknown>;
    expect(parsedLog.level).toBe("info");
    expect(parsedLog.event).toBe("health.check.ok");
    expect(parsedLog.correlationId).toBe(incomingId.toLowerCase());
    expect(typeof parsedLog.timestampUtc).toBe("string");
    expect(parsedLog.metadataSafe).toEqual({
      route: "/api/health",
      method: "GET",
      statusCode: 200,
    });
  });

  it("replaces malformed or unsafe x-oak-correlation-id with a fresh UUID v4", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const malformed = "not-a-uuid-value";
    const request = new Request("http://127.0.0.1:3000/api/health", {
      headers: {
        [CORRELATION_ID_HEADER]: malformed,
      },
    });

    const response = await GET(request);
    const returnedId = response.headers.get(CORRELATION_ID_HEADER);
    expect(returnedId).not.toBe(malformed);
    expect(isValidCorrelationId(returnedId)).toBe(true);
  });
});
