import "@testing-library/jest-dom/vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { OAK_ICON_NAMES, OakIcon } from "../../src/components/icons/OakIcons";
import {
  ActiveFiltersBar,
  AnalyticsDataTable,
  AppNavigation,
  Breadcrumbs,
  Button,
  CapacityBadge,
  CheckboxField,
  ConsentCheckboxBlock,
  DateField,
  DialogSheet,
  EventCard,
  FavouriteToggleButton,
  FilterChip,
  FormErrorSummary,
  IconButton,
  InlineAlert,
  LiveToast,
  MobileBottomNav,
  OakLink,
  OakLogo,
  PaginationNav,
  ParticipantTable,
  PriceSummary,
  ProgressBar,
  PublicationChecklistPanel,
  RadioGroupField,
  RegistrationSummaryCard,
  RemovableFilterChip,
  SearchInput,
  SelectField,
  SkeletonBlock,
  SkipLink,
  StateShell,
  StatusBadge,
  StepperProgress,
  SubNavTabs,
  TextareaField,
  TextField,
  TrajectoryMetricCard,
  formatEurCents,
} from "../../src/components/ui";

const FORBIDDEN_UNICODE_UI_GLYPHS = [
  "\u2302",
  "\u2315",
  "\u25C9",
  "\u25CE",
  "\u2699",
  "\u2661",
  "\u25EB",
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("P2-007 OAK UI Primitives & Accessibility Contract", () => {
  it("renders all 34 SVG icons without Unicode UI glyphs and respects reduced motion", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
    const { container, rerender } = render(
      <div>
        {OAK_ICON_NAMES.map((name) => (
          <OakIcon key={name} name={name} size={name === "status-success" ? 16 : 24} />
        ))}
      </div>,
    );

    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(OAK_ICON_NAMES.length);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("focusable", "false");
    }

    const text = container.textContent ?? "";
    for (const glyph of FORBIDDEN_UNICODE_UI_GLYPHS) {
      expect(text).not.toContain(glyph);
    }

    expect(container.querySelector(".oak-spinner")).toBeInTheDocument();

    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    rerender(<OakIcon name="state-loading" size={20} />);
    expect(container.querySelector(".oak-spinner")).not.toBeInTheDocument();
  });

  it("renders OakLogo across all variants and lockups without CSS filters", () => {
    const { container, rerender } = render(<OakLogo variant="primary" lockup="full" height={10} />);
    const svg = screen.getByRole("img", { name: /OAK/i });
    expect(svg).toHaveAttribute("height", "24");
    expect(svg.getAttribute("style")).toBeNull();

    rerender(<OakLogo variant="inverse" lockup="mark" height={16} />);
    expect(screen.getByRole("img")).toHaveAttribute("height", "20");

    rerender(<OakLogo variant="mono-dark" lockup="full" />);
    rerender(<OakLogo variant="mono-light" lockup="mark" decorative />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("handles Button, IconButton and FavouriteToggleButton states including disabled, loading and keyboard", async () => {
    const user = userEvent.setup();
    const onPrimary = vi.fn();
    const onIcon = vi.fn();
    const onToggleFav = vi.fn();

    const { rerender } = render(
      <div>
        <Button variant="primary" onClick={onPrimary} trailingIcon="action-chevron-right">
          Continuar al pago (23,50 EUR)
        </Button>
        <Button variant="secondary" surface="dark">
          Guardar borrador y salir
        </Button>
        <Button variant="tertiary" surface="dark" fullWidth>
          Limpiar filtros
        </Button>
        <Button variant="secondary" disabled disabledReason="Plazas agotadas en esta modalidad">
          Inscribirme en este reto
        </Button>
        <Button
          variant="primary"
          loading
          loadingLabel="Redirigiendo a Stripe..."
          onClick={onPrimary}
        >
          Continuar al pago
        </Button>
        <IconButton icon="action-filter" aria-label="Abrir filtros" onClick={onIcon} />
        <IconButton icon="action-close" aria-label="Cerrar en oscuro" surface="dark" disabled />
        <IconButton icon="action-retry" aria-label="Recargando" loading />
        <FavouriteToggleButton
          eventTitle="Trail Puentes Viejas"
          pressed={false}
          onToggle={onToggleFav}
          requiresAuthHint
        />
      </div>,
    );

    await user.click(screen.getByRole("button", { name: /Continuar al pago \(23,50 EUR\)/ }));
    expect(onPrimary).toHaveBeenCalledTimes(1);

    // Loading button must block duplicate invocation
    const loadingBtn = screen.getByRole("button", { name: /Redirigiendo a Stripe/ });
    expect(loadingBtn).toHaveAttribute("aria-busy", "true");
    await user.click(loadingBtn);
    expect(onPrimary).toHaveBeenCalledTimes(1);

    const disabledBtn = screen.getByRole("button", { name: /Inscribirme en este reto/ });
    expect(disabledBtn).toBeDisabled();
    expect(disabledBtn).toHaveAccessibleDescription("Plazas agotadas en esta modalidad");

    await user.click(screen.getByRole("button", { name: "Abrir filtros" }));
    expect(onIcon).toHaveBeenCalledTimes(1);

    const favBtn = screen.getByRole("button", {
      name: "Guardar Trail Puentes Viejas en favoritos",
    });
    expect(favBtn).toHaveAttribute("aria-pressed", "false");
    const authHint = screen.getByText("Al pulsar volverás a este reto tras entrar.");
    expect(authHint).toBeInTheDocument();
    expect(authHint.className).toContain("bg-[var(--oak-surface-raised)]");
    expect(favBtn).toHaveAccessibleDescription("Al pulsar volverás a este reto tras entrar.");
    await user.click(favBtn);
    expect(onToggleFav).toHaveBeenCalledTimes(1);

    rerender(
      <div>
        <Button variant="tertiary" surface="light">
          Volver
        </Button>
        <Button variant="secondary" surface="dark" disabled disabledReason="Solo lectura">
          Publicar
        </Button>
        <FavouriteToggleButton
          eventTitle="Trail Puentes Viejas"
          pressed
          loading
          compact
          onToggle={onToggleFav}
        />
        <FavouriteToggleButton
          eventTitle="Trail Puentes Viejas"
          pressed={false}
          disabled
          onToggle={onToggleFav}
        />
      </div>,
    );
    expect(
      screen.getByRole("button", { name: "Quitar Trail Puentes Viejas de favoritos" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("renders SkipLink and OakLink variants with safe external rel and current state", () => {
    render(
      <div>
        <SkipLink />
        <OakLink href="/explorar" variant="nav" current>
          Explorar
        </OakLink>
        <OakLink href="/mis-retos" variant="nav" surface="dark">
          Mis retos
        </OakLink>
        <OakLink href="/retos/trail-puentes-viejas-lozoya" variant="return">
          Volver a la ficha del reto
        </OakLink>
        <OakLink href="#politica" variant="inline" surface="dark">
          Política de cancelación
        </OakLink>
        <OakLink
          href="https://pagos-demo.invalid/es"
          target="_blank"
          variant="return"
          surface="dark"
        >
          Pasarela externa
        </OakLink>
      </div>,
    );

    expect(screen.getByRole("link", { name: "Saltar al contenido" })).toHaveAttribute(
      "href",
      "#contenido-principal",
    );
    expect(screen.getByRole("link", { name: "Explorar" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Pasarela externa" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
  });

  it("renders all F-03 FormFields with persistent labels, error linking, read-only, disabled, verifying and FormErrorSummary", async () => {
    const user = userEvent.setup();
    const onRadioChange = vi.fn();

    render(
      <form>
        <FormErrorSummary
          errors={[
            {
              fieldId: "email-field",
              label: "Correo electrónico",
              message: "Introduce un correo válido terminado en .invalid.",
            },
          ]}
        />
        <FormErrorSummary errors={[]} />
        <TextField
          id="email-field"
          label="Correo electrónico"
          required
          hint="Usa tu dirección de contacto."
          error="Introduce un correo válido terminado en .invalid."
        />
        <TextField label="Referencia de inscripción" readOnly defaultValue="OAK-DEMO-2027-0003" />
        <TextField
          label="Invitación"
          verifying
          verifyingText="Validando invitación..."
          optionalLabel
        />
        <TextField
          label="Tarifa bloqueada"
          disabled
          disabledReason="La modalidad ya tiene inscripciones confirmadas."
        />
        <DateField label="Fecha preferida" optionalLabel />
        <TextareaField
          label="Notas para la organización"
          optionalLabel
          hint="Máximo 250 caracteres."
          error="Supera el límite permitido."
        />
        <TextareaField label="Resumen en lectura" readOnly defaultValue="Solo lectura" />
        <SelectField
          label="Municipio en Madrid"
          required
          placeholderOption="Selecciona municipio"
          options={[
            { value: "lozoya", label: "Lozoya" },
            { value: "getafe", label: "Getafe" },
          ]}
        />
        <CheckboxField
          label="Acepto el reglamento de la prueba"
          required
          error="Debes aceptar el reglamento para continuar."
        />
        <CheckboxField
          label="Recibir avisos operativos"
          optionalLabel
          disabled
          disabledReason="No disponible"
        />
        <RadioGroupField
          name="modality"
          legend="Elige tu modalidad"
          required
          value="short"
          onChange={onRadioChange}
          options={[
            { value: "short", label: "Trail 14 km", description: "23,50 EUR" },
            { value: "long", label: "Trail 25 km", description: "32,00 EUR" },
            { value: "closed", label: "Trail 42 km", disabled: true },
          ]}
        />
      </form>,
    );

    const emailInput = screen.getByLabelText(/Correo electrónico/);
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(emailInput).toHaveAccessibleDescription(/Introduce un correo válido/);

    expect(screen.getByText("Hay 1 campo por revisar antes de continuar")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Correo electrónico:/ })).toHaveAttribute(
      "href",
      "#email-field",
    );
    expect(screen.getByLabelText(/Referencia de inscripción/)).toHaveAttribute("readonly");
    expect(screen.getByLabelText(/Invitación/)).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/Tarifa bloqueada/)).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: /Trail 25 km/ }));
    expect(onRadioChange).toHaveBeenCalledWith("long");
  });

  it("handles SearchInput, FilterChip, RemovableFilterChip and ActiveFiltersBar", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const onClear = vi.fn();
    const onToggleChip = vi.fn();
    const onRemoveFilter = vi.fn();
    const onClearAll = vi.fn();

    const { rerender } = render(
      <div>
        <SearchInput
          initialQuery="Lozoya"
          disciplineOptions={[
            { value: "trail", label: "Trail" },
            { value: "running", label: "Running" },
          ]}
          municipalityOptions={[{ value: "lozoya", label: "Lozoya" }]}
          onSearch={onSearch}
          onClear={onClear}
          resultsAnnouncement="Mostrando 2 retos en Madrid"
        />
        <FilterChip label="Trail" selected onToggle={onToggleChip} />
        <FilterChip label="Running" selected={false} onToggle={onToggleChip} />
        <FilterChip label="Agotado" selected={false} disabled onToggle={onToggleChip} />
        <ActiveFiltersBar
          filters={[{ id: "disciplina", category: "Disciplina", valueLabel: "Trail" }]}
          onRemoveFilter={onRemoveFilter}
          onClearAll={onClearAll}
          resultsCountAnnouncement="Mostrando 4 retos"
        />
      </div>,
    );

    await user.click(screen.getByRole("button", { name: "Buscar retos" }));
    expect(onSearch).toHaveBeenCalledWith({ query: "Lozoya", discipline: "", municipality: "" });

    await user.click(screen.getByRole("button", { name: "Limpiar búsqueda" }));
    expect(onClear).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Running" }));
    expect(onToggleChip).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Quitar filtro Disciplina: Trail" }));
    expect(onRemoveFilter).toHaveBeenCalledWith("disciplina");

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);

    rerender(
      <div>
        <SearchInput onSearch={onSearch} error="Máximo 80 caracteres." />
        <RemovableFilterChip category="Nivel" valueLabel="Medio" onRemove={onRemoveFilter} />
        <ActiveFiltersBar
          filters={[]}
          onRemoveFilter={onRemoveFilter}
          onClearAll={onClearAll}
          resultsCountAnnouncement="Mostrando 0 filtros"
        />
      </div>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Máximo 80 caracteres.");
  });

  it("renders EventCard, RegistrationSummaryCard and TrajectoryMetricCard with synthetic data only", async () => {
    const user = userEvent.setup();
    const onToggleFav = vi.fn();

    const { container } = render(
      <div>
        <EventCard
          slug="trail-puentes-viejas-lozoya"
          title="Trail Puentes Viejas"
          disciplineLabel="Trail"
          startsAtLabel="Domingo, 18 de abril de 2027, 09:30"
          municipality="Lozoya"
          distanceLabel="14 km"
          elevationLabel="+420 m"
          levelLabel="Medio"
          startingPriceCents={2350}
          capacityState="last_spot"
          isFavourite={false}
          onToggleFavourite={onToggleFav}
        />
        <RegistrationSummaryCard
          registrationCode="OAK-DEMO-2027-0003"
          eventTitle="Trail Puentes Viejas"
          modalityName="Trail 14 km"
          startsAtLabel="18/04/2027 09:30"
          countdownLabel="Faltan 12 días"
          status="CONFIRMED"
          totalCents={2350}
          actionHref="/retos/trail-puentes-viejas-lozoya"
          actionLabel="Ver ficha del reto"
        />
        <RegistrationSummaryCard
          registrationCode="OAK-DEMO-2027-0004"
          eventTitle="Encuentro Atlético del Henares"
          modalityName="5 km popular"
          startsAtLabel="25/04/2027 10:00"
          countdownLabel="Pendiente"
          status="PENDING_PAYMENT"
          totalCents={0}
          actionHref="/inscripciones/demo/resultado"
          actionLabel="Actualizar estado"
        />
        <TrajectoryMetricCard
          label="Retos completados"
          value="2"
          explanation="Basado en inscripciones confirmadas de eventos completados."
          surface="inverse"
        />
        <TrajectoryMetricCard
          label="Kilómetros acumulados"
          value="29 km"
          explanation="Suma verificada de tus pruebas finalizadas."
          surface="raised"
        />
      </div>,
    );

    const cardLink = screen.getByRole("link", { name: "Ver ficha de Trail Puentes Viejas" });
    const favButton = screen.getByRole("button", {
      name: "Guardar Trail Puentes Viejas en favoritos",
    });
    expect(cardLink.contains(favButton)).toBe(false);
    await user.click(favButton);
    expect(onToggleFav).toHaveBeenCalledTimes(1);

    expect(screen.getByText("OAK-DEMO-2027-0003")).toBeInTheDocument();
    expect(screen.getByText("29 km")).toBeInTheDocument();
    expect(() => assertNoBannedMockData(container.textContent)).not.toThrow();
  });

  it("enforces athlete 4-item nav, /pro conditional switch, /soporte omission and MobileBottomNav checkout hiding", async () => {
    const user = userEvent.setup();
    const onLogout = vi.fn();

    const { rerender } = render(
      <div>
        <AppNavigation mode="athlete" currentPath="/mis-retos/favoritos" user={null} />
        <MobileBottomNav currentPath="/explorar" />
        <SubNavTabs
          tabs={[
            { label: "Inscripciones", href: "/mis-retos", current: false },
            { label: "Favoritos", href: "/mis-retos/favoritos", current: true },
          ]}
        />
        <Breadcrumbs
          items={[
            { label: "Inicio", href: "/" },
            { label: "Mis retos", href: "/mis-retos" },
            { label: "Favoritos" },
          ]}
        />
      </div>,
    );

    const primaryNav = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(within(primaryNav).getAllByRole("link")).toHaveLength(4);
    expect(screen.queryByRole("link", { name: /Soporte/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Espacio organizador/i })).not.toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Navegación inferior móvil" }),
    ).toBeInTheDocument();
    const breadcrumbsNav = screen.getByRole("navigation", { name: "Ruta de migas de pan" });
    const breadcrumbChevrons = breadcrumbsNav.querySelectorAll("svg");
    expect(breadcrumbChevrons.length).toBeGreaterThan(0);
    for (const chevron of breadcrumbChevrons) {
      expect(chevron.getAttribute("class")).toContain("text-[var(--oak-text-brand)]");
      expect(chevron.getAttribute("class")).not.toContain("text-[var(--oak-text-secondary)]");
    }

    rerender(
      <div>
        <AppNavigation
          mode="athlete"
          currentPath="/"
          user={{ displayName: "Sofía Molina (Demo)", hasActiveOrganizerMembership: true }}
          onLogout={onLogout}
        />
        <MobileBottomNav currentPath="/inscripciones/demo-id/pago" />
      </div>,
    );
    expect(screen.getByRole("link", { name: /Espacio organizador/i })).toHaveAttribute(
      "href",
      "/pro",
    );
    expect(
      screen.queryByRole("navigation", { name: "Navegación inferior móvil" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Cerrar sesión/ }));
    expect(onLogout).toHaveBeenCalledTimes(1);

    rerender(
      <AppNavigation
        mode="pro"
        currentPath="/pro/eventos/evt-1/participantes"
        activeEventId="evt-1"
        user={{ displayName: "Carmen Ortega", hasActiveOrganizerMembership: true }}
      />,
    );
    const proNav = screen.getByRole("navigation", { name: "Navegación de organizador" });
    expect(within(proNav).getAllByRole("link")).toHaveLength(5);
    expect(within(proNav).getByRole("link", { name: "Participantes" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("renders PriceSummary, StepperProgress and DialogSheet with Escape closing and focus management", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <div>
        <PriceSummary
          modalityName="Trail 14 km"
          unitAmountCents={2200}
          managementFeeCents={150}
          totalCents={2350}
          cancellationPolicySummary="Cancelación disponible hasta 15 días antes."
          cancellationPolicyHref="/retos/trail-puentes-viejas-lozoya#cancelacion"
        />
        <PriceSummary
          modalityName="5 km gratuita"
          unitAmountCents={0}
          managementFeeCents={0}
          totalCents={0}
        />
        <StepperProgress
          steps={[
            {
              id: "s1",
              label: "Modalidad",
              status: "completed",
              href: "/inscripciones/1/modalidad",
            },
            { id: "s2", label: "Datos", status: "current" },
            { id: "s3", label: "Revisión", status: "upcoming" },
            { id: "s4", label: "Pago", status: "error" },
          ]}
        />
        <DialogSheet
          variant="sheet"
          title="Filtros de retos"
          description="Selecciona disciplina y municipio."
          onOpenChange={onOpenChange}
          trigger={<Button variant="secondary">Abrir filtros</Button>}
          footer={<Button variant="primary">Aplicar filtros</Button>}
        >
          <p>Contenido del filtro</p>
        </DialogSheet>
      </div>,
    );

    expect(formatEurCents(2350)).toBe("23,50 EUR");
    expect(formatEurCents(Number.NaN)).toBe("0,00 EUR");
    expect(
      screen.getByText("0,00 EUR — Inscripción gratuita sin pasarela de pago"),
    ).toBeInTheDocument();
    expect(screen.getByText("Paso 2 de 4 · Datos")).toBeInTheDocument();

    const trigger = screen.getByRole("button", { name: "Abrir filtros" });
    await user.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    const dialog = screen.getByRole("dialog", { name: "Filtros de retos" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription("Selecciona disciplina y municipio.");
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("renders ParticipantTable, PaginationNav, AnalyticsDataTable, StatusBadge, InlineAlert, SkeletonBlock, ProgressBar and CompliancePanel", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onInspect = vi.fn();
    const onDismiss = vi.fn();
    const onPublish = vi.fn();
    const onConsentToggle = vi.fn();

    const { rerender } = render(
      <div>
        <ParticipantTable
          rows={[
            {
              id: "r1",
              registrationCode: "OAK-DEMO-2027-0003",
              fullName: "Sofía Molina",
              modalityName: "Trail 14 km",
              status: "CONFIRMED",
              totalCents: 2350,
              createdAtLabel: "2027-01-10",
              clubOrTeam: "Club Sierra Norte",
            },
            {
              id: "r2",
              registrationCode: "OAK-DEMO-2027-0004",
              fullName: "Lucas Herrero",
              modalityName: "5 km",
              status: "PENDING_PAYMENT",
              totalCents: 0,
              createdAtLabel: "2027-01-11",
              clubOrTeam: null,
            },
          ]}
          page={1}
          pageSize={2}
          totalItems={4}
          onPageChange={onPageChange}
          onInspectParticipant={onInspect}
        />
        <AnalyticsDataTable
          rows={[
            {
              label: "Trail 14 km",
              confirmedCount: 42,
              capacityLimit: 50,
              occupancyPercent: 84,
              revenueCents: 98700,
            },
          ]}
        />
        <StatusBadge tone="info" label="Modo prueba Stripe" />
        <CapacityBadge state="available" remainingSpots={12} />
        <CapacityBadge state="sold_out" />
        <CapacityBadge state="closed" />
        <CapacityBadge state="cancelled" />
        <InlineAlert
          tone="success"
          title="Reto guardado en favoritos"
          description="Puedes consultarlo en Mis retos."
          onDismiss={onDismiss}
        />
        <InlineAlert tone="warning" title="Pago pendiente" surface="dark" />
        <LiveToast visible tone="info" title="Borrador guardado" />
        <LiveToast visible={false} tone="info" title="Oculto" />
        <SkeletonBlock variant="text" count={1} />
        <ProgressBar label="Ocupación" value={84} />
        <PublicationChecklistPanel
          requirements={[
            {
              id: "c1",
              label: "Fecha y municipio en Madrid",
              satisfied: true,
              detail: "Verificado",
            },
            { id: "c2", label: "Reglamento publicado", satisfied: false },
          ]}
          canPublish
          onPublish={onPublish}
        />
        <ConsentCheckboxBlock
          items={[
            {
              id: "consent-privacy",
              consentType: "ACCOUNT_PRIVACY_POLICY",
              consentVersion: "v1.0",
              label: "Acepto la política de privacidad",
              policyHref: "/privacidad",
              required: true,
              checked: false,
            },
          ]}
          onToggle={onConsentToggle}
        />
      </div>,
    );

    expect(screen.getAllByText("Sofía Molina").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Prueba cancelada")).toBeInTheDocument();
    expect(screen.queryByText("Evento cancelado")).not.toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Ver detalle" })[0]!);
    expect(onInspect).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Página 2" }));
    expect(onPageChange).toHaveBeenCalledWith(2);

    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("button", { name: "Publicar evento" })).toBeDisabled();
    expect(screen.getByRole("table", { name: /Desglose de ocupación/ })).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /Acepto la política de privacidad/ }));
    expect(onConsentToggle).toHaveBeenCalledWith("consent-privacy", true);

    rerender(
      <div>
        <ParticipantTable rows={[]} loading />
        <ParticipantTable rows={[]} error="Error temporal" onRetry={onDismiss} />
        <ParticipantTable rows={[]} />
        <PaginationNav page={1} totalPages={1} onPageChange={onPageChange} />
        <PublicationChecklistPanel
          requirements={[{ id: "c1", label: "Todo listo", satisfied: true }]}
          canPublish
          onPublish={onPublish}
        />
        <PublicationChecklistPanel
          requirements={[{ id: "c1", label: "Todo listo", satisfied: true }]}
          canPublish={false}
          readOnly
        />
      </div>,
    );

    await user.click(screen.getByRole("button", { name: "Publicar evento" }));
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Solo lectura: tu rol no permite publicar eventos"),
    ).toBeInTheDocument();
  });

  it("enforces unique h1 (h1Count === 1) across loading/delayed/error/offline/403/404 in StateShell (P1-007 P2-02 / SPEC-05)", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onClearFilters = vi.fn();

    const kinds = [
      "loading",
      "delayed",
      "empty",
      "filtered-empty",
      "error",
      "offline",
      "403",
      "404",
    ] as const;

    for (const kind of kinds) {
      const { unmount } = render(
        <main>
          <StateShell
            kind={kind}
            asPageShell
            onRetry={
              kind === "error" || kind === "offline" || kind === "delayed" ? onRetry : undefined
            }
            onClearFilters={kind === "filtered-empty" ? onClearFilters : undefined}
          />
        </main>,
      );

      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      if (kind === "error") {
        await user.click(screen.getByRole("button", { name: "Reintentar" }));
      }
      if (kind === "offline") {
        await user.click(screen.getByRole("button", { name: "Reintentar conexión" }));
      }
      if (kind === "filtered-empty") {
        await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
      }
      unmount();
    }

    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onClearFilters).toHaveBeenCalledTimes(1);

    // Embedded inside ORG_VIEWER /comunicaciones which already owns the page <h1>
    render(
      <main>
        <h1>Comunicaciones de Trail Puentes Viejas</h1>
        <StateShell
          kind="403"
          asPageShell={false}
          description="El rol ORG_VIEWER no puede enviar briefings en sandbox."
        />
      </main>,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
  });

  it("covers remaining accessibility, dark-surface, pagination, dialog-sheet and edge-state variants", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const onPageChange = vi.fn();
    const onIconClick = vi.fn();

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { rerender } = render(
      <div>
        <OakLogo variant="inverse" lockup="mark" className="oak-custom-logo" />
        <OakLink href="/aviso" target="_blank">
          Aviso interno
        </OakLink>
        <OakLink href="https://example.invalid/reglamento">Reglamento externo</OakLink>
        <IconButton icon="action-filter" aria-label="Filtrar" loading onClick={onIconClick} />
        <SearchInput
          disciplineOptions={[{ value: "trail", label: "Trail" }]}
          municipalityOptions={[{ value: "lozoya", label: "Lozoya" }]}
          onSearch={onSearch}
        />
        <RegistrationSummaryCard
          registrationCode="OAK-DEMO-2027-0005"
          eventTitle="Trail Borrador"
          modalityName="10 km"
          startsAtLabel="2027-05-02"
          countdownLabel="En borrador"
          status="DRAFT"
          totalCents={1500}
          actionHref="/inscripciones/demo-draft"
          actionLabel="Continuar"
        />
        <RegistrationSummaryCard
          registrationCode="OAK-DEMO-2027-0006"
          eventTitle="Trail Cancelado"
          modalityName="10 km"
          startsAtLabel="2027-05-09"
          countdownLabel="Cancelado"
          status="CANCELLED"
          totalCents={1500}
          actionHref="/inscripciones/demo-cancelled"
          actionLabel="Ver detalle"
        />
        <RegistrationSummaryCard
          registrationCode="OAK-DEMO-2027-0007"
          eventTitle="Trail Reembolsado"
          modalityName="10 km"
          startsAtLabel="2027-05-16"
          countdownLabel="Reembolsado"
          status="REFUNDED"
          totalCents={1500}
          actionHref="/inscripciones/demo-refunded"
          actionLabel="Ver justificante"
        />
        <ParticipantTable
          rows={[
            {
              id: "r3",
              registrationCode: "OAK-DEMO-2027-0008",
              fullName: "Elena Pardo",
              modalityName: "Trail 14 km",
              status: "CANCELLED",
              totalCents: 2350,
              createdAtLabel: "2027-01-12",
              clubOrTeam: null,
            },
            {
              id: "r4",
              registrationCode: "OAK-DEMO-2027-0009",
              fullName: "Mateo Navarro",
              modalityName: "Trail 14 km",
              status: "REFUNDED",
              totalCents: 2350,
              createdAtLabel: "2027-01-13",
              clubOrTeam: "Madrid Trail",
            },
          ]}
          page={2}
          pageSize={1}
          totalItems={3}
          onPageChange={onPageChange}
          readOnly
        />
        <PaginationNav page={3} totalPages={3} onPageChange={onPageChange} />
        <StatusBadge tone="success" label="OK oscuro" surface="dark" />
        <StatusBadge tone="warning" label="Aviso oscuro" surface="dark" />
        <StatusBadge tone="danger" label="Error oscuro" surface="dark" />
        <StatusBadge tone="disabled" label="Deshabilitado oscuro" surface="dark" />
        <StatusBadge tone="disabled" label="Deshabilitado claro" />
        <CapacityBadge state="available" />
        <CapacityBadge state="last_spot" />
        <InlineAlert tone="success" title="Guardado oscuro" surface="dark" liveMode="off" />
        <InlineAlert tone="danger" title="Error oscuro" surface="dark" />
        <InlineAlert tone="danger" title="Error claro" />
        <SkeletonBlock variant="row" count={1} />
        <SkeletonBlock variant="card" count={1} />
        <ProgressBar label="Sin máximo" value={50} max={0} />
        <Breadcrumbs items={[]} />
        <StepperProgress steps={[]} />
        <ConsentCheckboxBlock
          items={[
            {
              id: "c-opt",
              consentType: "OPTIONAL_INFO",
              consentVersion: "v1.0",
              label: "Recibir avisos deportivos",
              checked: true,
              required: false,
            },
          ]}
          onToggle={vi.fn()}
        />
      </div>,
    );

    await user.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(onIconClick).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Nombre del reto o zona"), "Lozoya");
    await user.selectOptions(screen.getByLabelText("Disciplina"), "trail");
    await user.selectOptions(screen.getByLabelText("Municipio en Madrid"), "lozoya");
    await user.click(screen.getByRole("button", { name: "Buscar retos" }));
    expect(onSearch).toHaveBeenCalledWith({
      query: "Lozoya",
      discipline: "trail",
      municipality: "lozoya",
    });

    await user.click(screen.getAllByRole("button", { name: "Anterior" })[0]!);
    await user.click(screen.getAllByRole("button", { name: "Siguiente" })[0]!);
    expect(onPageChange).toHaveBeenCalledWith(1);
    expect(onPageChange).toHaveBeenCalledWith(3);

    expect(screen.getByRole("progressbar", { name: "Sin máximo" })).toHaveAttribute(
      "aria-valuenow",
      "50",
    );

    rerender(
      <div>
        <SearchInput disabled onSearch={onSearch} />
        <DialogSheet defaultOpen variant="sheet" title="Panel rápido">
          <p>Contenido de hoja inferior</p>
        </DialogSheet>
      </div>,
    );
    const fallbackDialog = screen.getByRole("dialog", { name: "Panel rápido" });
    expect(fallbackDialog).toBeInTheDocument();
    expect(fallbackDialog).toHaveAccessibleDescription("Panel rápido");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.submit(screen.getByRole("search"));
    expect(onSearch).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it("supports accessible password visibility toggle (uncontrolled, controlled, disabled) and FormErrorSummary ref focus", async () => {
    const user = userEvent.setup();
    const onVisibleChange = vi.fn();
    const summaryRef = createRef<HTMLDivElement>();

    const { rerender } = render(
      <div>
        <FormErrorSummary
          ref={summaryRef}
          errors={[{ fieldId: "pwd-uncontrolled", label: "Clave", message: "Obligatoria." }]}
          liveStatusMessage="Revisa el campo señalado en el formulario (1 error)."
        />
        <TextField id="pwd-plain" type="password" label="Clave sin toggle" />
        <TextField
          id="pwd-uncontrolled"
          type="password"
          passwordToggle
          label="Clave libre"
          onPasswordVisibleChange={onVisibleChange}
        />
        <TextField
          id="pwd-controlled"
          type="password"
          passwordToggle
          passwordVisible={false}
          label="Clave controlada"
          onPasswordVisibleChange={onVisibleChange}
        />
        <TextField
          id="pwd-disabled"
          type="password"
          passwordToggle
          disabled
          label="Clave bloqueada"
        />
      </div>,
    );

    summaryRef.current?.focus();
    expect(document.activeElement).toBe(summaryRef.current);
    const liveStatus = screen.getByRole("status");
    expect(liveStatus).toHaveAttribute("aria-live", "polite");
    expect(liveStatus).toHaveAttribute("aria-atomic", "true");
    expect(liveStatus).toHaveClass("sr-only");
    expect(liveStatus).toHaveTextContent("Revisa el campo señalado en el formulario (1 error).");

    expect(screen.getByLabelText("Clave sin toggle")).toHaveAttribute("type", "password");
    const toggles = screen.getAllByRole("button", { name: "Mostrar contraseña" });
    expect(toggles).toHaveLength(3);

    const uncontrolledInput = screen.getByLabelText("Clave libre");
    const uncontrolledToggle = toggles[0]!;
    expect(uncontrolledInput).toHaveAttribute("type", "password");
    expect(uncontrolledInput).toHaveAttribute("spellcheck", "false");
    expect(uncontrolledInput).toHaveAttribute("autocapitalize", "none");
    expect(uncontrolledInput).toHaveAttribute("autocorrect", "off");
    expect(uncontrolledToggle).toHaveAttribute("aria-controls", "pwd-uncontrolled");
    expect(uncontrolledToggle).toHaveAttribute("aria-pressed", "false");
    expect(uncontrolledToggle).toHaveAttribute("type", "button");
    expect(uncontrolledToggle.className).toContain("min-h-[48px]");
    expect(uncontrolledToggle.className).toContain("min-w-[48px]");

    await user.click(uncontrolledToggle);
    expect(uncontrolledInput).toHaveAttribute("type", "text");
    expect(onVisibleChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const controlledToggle = toggles[1]!;
    await user.click(controlledToggle);
    expect(screen.getByLabelText("Clave controlada")).toHaveAttribute("type", "password");
    expect(onVisibleChange).toHaveBeenLastCalledWith(true);

    const disabledToggle = toggles[2]!;
    expect(disabledToggle).toBeDisabled();

    rerender(
      <TextField
        id="pwd-controlled"
        type="password"
        passwordToggle
        passwordVisible
        label="Clave controlada"
        onPasswordVisibleChange={onVisibleChange}
      />,
    );
    expect(screen.getByLabelText("Clave controlada")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
