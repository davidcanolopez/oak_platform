import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadParticipantsCsv, isCsvContentType } from "@/components/pro/pro-ops-api";

const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const MOD_1 = "50000000-0000-4000-8000-000000000001";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("pro-ops-api CSV download helper", () => {
  it("validates strict text/csv content type", () => {
    expect(isCsvContentType(null)).toBe(false);
    expect(isCsvContentType("text/csv")).toBe(true);
    expect(isCsvContentType("TEXT/CSV; charset=utf-8")).toBe(true);
    expect(isCsvContentType("application/json")).toBe(false);
    expect(isCsvContentType("text/html; charset=utf-8")).toBe(false);
  });

  it("downloads sanitized Blob CSV with same-origin credentials and revokes object URL without storage", async () => {
    vi.useFakeTimers();
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:http://localhost/csv-1");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe("participantes-trail-ok.csv");
      expect(this.href).toBe("blob:http://localhost/csv-1");
    });

    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("codigo_inscripcion\r\nOAK-1\r\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="participantes-trail-ok.csv"',
        },
      }),
    );

    const result = await downloadParticipantsCsv({
      eventId: EVENT_1,
      modalidadId: MOD_1,
      estado: "CONFIRMED",
      fetchImpl,
    });

    expect(result).toEqual({ ok: true, filename: "participantes-trail-ok.csv" });
    expect(fetchImpl).toHaveBeenCalledWith(
      `/api/v1/pro/events/${EVENT_1}/participants/export.csv?modalidadId=${MOD_1}&estado=CONFIRMED`,
      expect.objectContaining({ method: "GET", credentials: "same-origin" }),
    );
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:http://localhost/csv-1");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("handles offline, network throw, invalid content-type and 401/403/422/429/500 errors", async () => {
    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(await downloadParticipantsCsv({ eventId: EVENT_1 })).toMatchObject({
      ok: false,
      code: "OFFLINE",
    });
    onLineSpy.mockReturnValue(true);

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("net")),
      }),
    ).toMatchObject({ ok: false, code: "NETWORK_ERROR" });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      }),
    ).toMatchObject({ ok: false, code: "INVALID_CONTENT_TYPE" });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "UNAUTHORIZED", userMessageEs: "Caducada" }), {
            status: 401,
          }),
        ),
      }),
    ).toMatchObject({ ok: false, status: 401, requiresLogin: true });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(
            new Response(JSON.stringify({ code: "FORBIDDEN" }), { status: 403 }),
          ),
      }),
    ).toMatchObject({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      title: "Descarga CSV no permitida",
    });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: "CSV_EXPORT_LIMIT_EXCEEDED",
              userMessageEs: "Más de 10.000 filas.",
            }),
            { status: 422 },
          ),
        ),
      }),
    ).toMatchObject({
      ok: false,
      status: 422,
      code: "CSV_EXPORT_LIMIT_EXCEEDED",
      description: "Más de 10.000 filas.",
    });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS" }), {
            status: 429,
            headers: { "Retry-After": "45" },
          }),
        ),
      }),
    ).toMatchObject({
      ok: false,
      status: 429,
      retryAfterSeconds: 45,
      description: expect.stringContaining("45 segundos"),
    });

    expect(
      await downloadParticipantsCsv({
        eventId: EVENT_1,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: "INTERNAL_ERROR",
              correlationId: "a0000000-0000-4000-8000-000000000001",
            }),
            { status: 500 },
          ),
        ),
      }),
    ).toMatchObject({
      ok: false,
      status: 500,
      description: expect.stringContaining("a0000000-0000-4000-8000-000000000001"),
    });
  });
});
