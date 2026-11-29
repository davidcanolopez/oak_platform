(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const REFERENCE_NOW_ISO = "2026-11-27T12:00:00Z";
  const REFERENCE_NOW_MS = Date.parse(REFERENCE_NOW_ISO);

  const MADRID_MUNICIPALITIES = [
    "Alcalá de Henares",
    "Alcobendas",
    "Alcorcón",
    "Alpedrete",
    "Aranjuez",
    "Arganda del Rey",
    "Becerril de la Sierra",
    "Boadilla del Monte",
    "Buitrago del Lozoya",
    "Bustarviejo",
    "Cercedilla",
    "Chinchón",
    "Ciempozuelos",
    "Collado Mediano",
    "Collado Villalba",
    "Colmenar Viejo",
    "Coslada",
    "El Boalo",
    "El Escorial",
    "Fuenlabrada",
    "Galapagar",
    "Getafe",
    "Guadarrama",
    "Hoyo de Manzanares",
    "Las Rozas de Madrid",
    "Leganés",
    "Los Molinos",
    "Lozoya",
    "Madrid",
    "Majadahonda",
    "Manzanares el Real",
    "Mejorada del Campo",
    "Miraflores de la Sierra",
    "Moralzarzal",
    "Móstoles",
    "Navacerrada",
    "Navalcarnero",
    "Paracuellos de Jarama",
    "Parla",
    "Patones",
    "Pinto",
    "Pozuelo de Alarcón",
    "Rascafría",
    "Rivas-Vaciamadrid",
    "San Lorenzo de El Escorial",
    "San Martín de Valdeiglesias",
    "San Sebastián de los Reyes",
    "Soto del Real",
    "Torrejón de Ardoz",
    "Torrelodones",
    "Tres Cantos",
    "Valdemorillo",
    "Valdemoro",
    "Villanueva de la Cañada",
    "Villaviciosa de Odón",
  ];

  const D1_DECISIONS = [
    { id: "D1-01", label: "Contrato de marca y UX y responsables", status: "PENDING_D1_APPROVAL" },
    {
      id: "D1-02",
      label: "Tokens canónicos de color, espaciado, radio y motion",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-03",
      label: "Masters vectoriales del logotipo y área de respeto",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-04",
      label: "Tipografías locales WOFF2 (Sora/Inter) sin CDN externo",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-05",
      label: "Paleta semántica (success/warning/danger/disabled/viz)",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-06",
      label: "Política es-ES y promesa maestra en portada",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-07",
      label: "Navegación 4 ítems, /mis-retos/favoritos y /soporte",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-08",
      label: "Inscripción en 4 etapas y Stripe Hosted Checkout test",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-09",
      label: "Bloqueo de DNI/NIE/pasaporte y cero datos clínicos",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-10",
      label: "Campos de ficha, operativa /pro y rol ORG_VIEWER",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-11",
      label: "Inventario 16 familias, estados 9+9+9 e iconos SVG",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-12",
      label: "Pipeline AVIF/WebP y patrón topográfico SVG fallback",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-13",
      label: "Plan de pruebas WCAG 2.2 AA (NVDA + móvil)",
      status: "PENDING_D1_APPROVAL",
    },
    {
      id: "D1-14",
      label: "Baselines de regresión visual en 5 viewports",
      status: "PENDING_D1_APPROVAL",
    },
  ];

  const INITIAL_SEED = {
    organizations: [
      {
        id: "10000000-0000-4000-8000-000000000001",
        slug: "club-senderos-del-lozoya",
        displayName: "Club Deportivo Senderos del Lozoya",
        region: "Comunidad de Madrid",
        municipality: "Buitrago del Lozoya",
        publicDescription:
          "Organización sintética de pruebas de trail de montaña en la zona norte de la Comunidad de Madrid.",
        publicContactEmail: "contacto-lozoya@oak-demo.invalid",
        status: "ACTIVE",
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        slug: "club-popular-manzanares-sur",
        displayName: "Club Popular Manzanares Sur",
        region: "Comunidad de Madrid",
        municipality: "Getafe",
        publicDescription:
          "Organización sintética de carreras populares urbanas y de parque en la Comunidad de Madrid.",
        publicContactEmail: "contacto-manzanares@oak-demo.invalid",
        status: "ACTIVE",
      },
    ],
    accounts: [
      {
        key: "ANONYMOUS",
        roleBadge: "Visitante sin sesión",
        id: null,
        platformRole: "ANONYMOUS",
        mfaVerified: false,
        email: null,
        displayName: "Visitante anónimo",
        membership: null,
        athleteProfile: null,
      },
      {
        key: "ATHLETE_HISTORY",
        roleBadge: "ATHLETE (con historial)",
        id: "20000000-0000-4000-8000-000000000001",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "atleta.historial@oak-demo.invalid",
        displayName: "Sofía Molina (Demo)",
        membership: null,
        athleteProfile: {
          fullName: "Sofía Molina (Demo)",
          phone: "600 112 233",
          birthDate: "1992-05-14",
          municipality: "Madrid",
          emergencyContact: "Contacto Demo (600 998 877)",
          clubOrTeam: "Grupo Demo Montaña Madrid",
          preferredDisciplines: ["trail", "running"],
          preferredLevel: "MEDIO",
        },
      },
      {
        key: "ATHLETE_NEW",
        roleBadge: "ATHLETE (sin retos)",
        id: "20000000-0000-4000-8000-000000000002",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "atleta.nuevo@oak-demo.invalid",
        displayName: "Lucas Herrero (Demo)",
        membership: null,
        athleteProfile: {
          fullName: "Lucas Herrero (Demo)",
          phone: "",
          birthDate: "1996-09-21",
          municipality: "Getafe",
          emergencyContact: "",
          clubOrTeam: "",
          preferredDisciplines: ["running"],
          preferredLevel: "INICIACION",
        },
      },
      {
        key: "ORG_OWNER",
        roleBadge: "ORG_OWNER ACTIVE (Org 1)",
        id: "20000000-0000-4000-8000-000000000003",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "org1.gestor@oak-demo.invalid",
        displayName: "Carmen Ortega (Demo Org 1)",
        membership: {
          organizationId: "10000000-0000-4000-8000-000000000001",
          orgRole: "ORG_OWNER",
          status: "ACTIVE",
        },
        athleteProfile: {
          fullName: "Carmen Ortega (Demo Org 1)",
          phone: "600 223 344",
          birthDate: "1986-03-11",
          municipality: "Buitrago del Lozoya",
          emergencyContact: "Club Lozoya (600 223 300)",
          clubOrTeam: "Club Deportivo Senderos del Lozoya",
          preferredDisciplines: ["trail"],
          preferredLevel: "AVANZADO",
        },
      },
      {
        key: "ORG_OWNER_ORG2",
        roleBadge: "ORG_OWNER ACTIVE (Org 2)",
        id: "20000000-0000-4000-8000-000000000004",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "org2.gestor@oak-demo.invalid",
        displayName: "Javier Serrano (Demo Org 2)",
        membership: {
          organizationId: "10000000-0000-4000-8000-000000000002",
          orgRole: "ORG_OWNER",
          status: "ACTIVE",
        },
        athleteProfile: {
          fullName: "Javier Serrano (Demo Org 2)",
          phone: "600 334 455",
          birthDate: "1984-07-22",
          municipality: "Getafe",
          emergencyContact: "Club Manzanares (600 334 400)",
          clubOrTeam: "Club Popular Manzanares Sur",
          preferredDisciplines: ["running"],
          preferredLevel: "MEDIO",
        },
      },
      {
        key: "ORG_VIEWER",
        roleBadge: "ORG_VIEWER ACTIVE (Org 2)",
        id: "20000000-0000-4000-8000-000000000007",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "org2.lector@oak-demo.invalid",
        displayName: "Irene Pardo (Demo Lectora Org 2)",
        membership: {
          organizationId: "10000000-0000-4000-8000-000000000002",
          orgRole: "ORG_VIEWER",
          status: "ACTIVE",
        },
        athleteProfile: {
          fullName: "Irene Pardo (Demo Lectora Org 2)",
          phone: "600 445 566",
          birthDate: "1990-11-04",
          municipality: "Getafe",
          emergencyContact: "",
          clubOrTeam: "Club Popular Manzanares Sur",
          preferredDisciplines: ["running"],
          preferredLevel: "MEDIO",
        },
      },
      {
        key: "ORG_REVOKED",
        roleBadge: "ORG_MANAGER REVOKED",
        id: "20000000-0000-4000-8000-000000000006",
        platformRole: "ATHLETE",
        mfaVerified: false,
        email: "org1.revocado@oak-demo.invalid",
        displayName: "Raúl Blanco (Demo Revocado)",
        membership: {
          organizationId: "10000000-0000-4000-8000-000000000001",
          orgRole: "ORG_MANAGER",
          status: "REVOKED",
        },
        athleteProfile: {
          fullName: "Raúl Blanco (Demo Revocado)",
          phone: "600 556 677",
          birthDate: "1988-01-19",
          municipality: "Madrid",
          emergencyContact: "",
          clubOrTeam: "",
          preferredDisciplines: ["trail"],
          preferredLevel: "MEDIO",
        },
      },
      {
        key: "ADMIN_MFA",
        roleBadge: "ADMIN + MFA verificado",
        id: "20000000-0000-4000-8000-000000000008",
        platformRole: "ADMIN",
        mfaVerified: true,
        email: "admin.soporte@oak-demo.invalid",
        displayName: "Soporte OAK (Demo Admin)",
        membership: null,
        athleteProfile: null,
      },
    ],
    events: [
      {
        id: "40000000-0000-4000-8000-000000000001",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "trail-puentes-viejas-lozoya",
        title: "Trail Puentes Viejas",
        discipline: "trail",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "Buitrago del Lozoya",
        locationName: "Área recreativa de Puentes Viejas",
        startsAtUtc: "2027-04-18T07:30:00Z",
        registrationClosesAtUtc: "2027-04-15T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary:
          "Avituallamientos sólidos y líquidos, seguro de accidentes de la prueba y cronometraje oficial.",
        safetySummary:
          "Balizado integral de senderos, tres puntos de control médico y vía de evacuación forestal.",
        regulationSummary:
          "Uso obligatorio de zapatillas de montaña, cortavientos y recipiente reutilizable en avituallamientos.",
        cancellationPolicySummary:
          "Devolución íntegra hasta 14 días antes de la prueba según reglamento sintético.",
        publicContactEmail: "puentes-viejas@oak-demo.invalid",
        privateOpsNote:
          "Nota interna EventPrivateOps (no pública): confirmar permisos forestales del tramo norte 10 días antes.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000001",
            name: "Trail Corto 14K",
            distanceMeters: 14000,
            elevationGainMeters: 420,
            level: "MEDIO",
            timeLimitMinutes: 180,
            capacityLimit: 180,
            reservedCount: 64,
            remainingSpots: 116,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000001",
                label: "General",
                amountCents: 2200,
                managementFeeCents: 150,
                totalCents: 2350,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-04-15T21:59:59Z",
                maxQuantity: 180,
              },
            ],
          },
          {
            id: "50000000-0000-4000-8000-000000000002",
            name: "Trail Largo 28K",
            distanceMeters: 28000,
            elevationGainMeters: 1150,
            level: "AVANZADO",
            timeLimitMinutes: 330,
            capacityLimit: 120,
            reservedCount: 45,
            remainingSpots: 75,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000002",
                label: "Anticipada",
                amountCents: 2800,
                managementFeeCents: 200,
                totalCents: 3000,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-01-31T22:59:59Z",
                maxQuantity: 60,
              },
              {
                id: "60000000-0000-4000-8000-000000000003",
                label: "Ordinaria",
                amountCents: 3400,
                managementFeeCents: 200,
                totalCents: 3600,
                currency: "EUR",
                validFromUtc: "2027-02-01T00:00:00Z",
                validUntilUtc: "2027-04-15T21:59:59Z",
                maxQuantity: 60,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000002",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "subida-la-najarra-miraflores",
        title: "Subida a La Najarra",
        discipline: "trail",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "Miraflores de la Sierra",
        locationName: "Puerto de la Morcuera",
        startsAtUtc: "2027-05-09T07:00:00Z",
        registrationClosesAtUtc: "2027-05-06T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary:
          "Seguro de día en montaña, tres avituallamientos en altura y bolsa de corredor.",
        safetySummary:
          "Material obligatorio revisado en salida; apoyo de rescate en cima y cruce de pistas.",
        regulationSummary:
          "Recorrido balizado de alta montaña; obligatorio teléfono con batería completa y manta térmica.",
        cancellationPolicySummary: "Reembolso del 80 % hasta 10 días antes de la salida.",
        publicContactEmail: "najarra@oak-demo.invalid",
        privateOpsNote:
          "Nota interna EventPrivateOps: coordinar refuerzo de voluntarios en collado.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000003",
            name: "Recorrido Clásico 19K",
            distanceMeters: 19000,
            elevationGainMeters: 890,
            level: "AVANZADO",
            timeLimitMinutes: 240,
            capacityLimit: 100,
            reservedCount: 99,
            remainingSpots: 1,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000004",
                label: "Último tramo",
                amountCents: 3100,
                managementFeeCents: 200,
                totalCents: 3300,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-05-06T21:59:59Z",
                maxQuantity: 100,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000003",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "circular-monte-abantos-escorial",
        title: "Circular Monte Abantos",
        discipline: "trail",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "San Lorenzo de El Escorial",
        locationName: "Pinar de la Herrería",
        startsAtUtc: "2027-05-23T07:00:00Z",
        registrationClosesAtUtc: "2027-05-20T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Avituallamiento en cumbre y zona de recuperación en meta.",
        safetySummary: "Acceso accesible para acompañantes en el área recreativa de salida.",
        regulationSummary:
          "Control de paso en collado principal y respeto estricto de pistas forestales.",
        cancellationPolicySummary:
          "Sin devolución una vez completado el cupo total salvo suspensión organizativa.",
        publicContactEmail: "abantos@oak-demo.invalid",
        privateOpsNote: "Cupo completo; solo gestionar bajas voluntarias si aplican.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000004",
            name: "Montaña 22K",
            distanceMeters: 22000,
            elevationGainMeters: 960,
            level: "MEDIO",
            timeLimitMinutes: 270,
            capacityLimit: 150,
            reservedCount: 150,
            remainingSpots: 0,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000005",
                label: "General",
                amountCents: 2900,
                managementFeeCents: 200,
                totalCents: 3100,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-05-20T21:59:59Z",
                maxQuantity: 150,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000004",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "kilometro-vertical-barranca-navacerrada",
        title: "Kilómetro Vertical de la Barranca",
        discipline: "trail",
        status: "DRAFT",
        region: "Comunidad de Madrid",
        municipality: "Navacerrada",
        locationName: "Valle de la Barranca",
        startsAtUtc: "2027-09-12T08:00:00Z",
        registrationClosesAtUtc: "2027-09-09T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Cronometraje individual y avituallamiento líquido en meta.",
        safetySummary: "Salidas escalonadas cada 30 segundos en pista ancha.",
        regulationSummary: "Borrador técnico pendiente de revisión de salidas escalonadas.",
        cancellationPolicySummary: "Política provisional sujeta a publicación definitiva.",
        publicContactEmail: "barranca@oak-demo.invalid",
        privateOpsNote: "Pendiente validar horario de salida en Parque Nacional.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000005",
            name: "Ascenso Vertical 7K",
            distanceMeters: 7200,
            elevationGainMeters: 1020,
            level: "AVANZADO",
            timeLimitMinutes: 120,
            capacityLimit: 80,
            reservedCount: 0,
            remainingSpots: 80,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000006",
                label: "Borrador",
                amountCents: 2600,
                managementFeeCents: 150,
                totalCents: 2750,
                currency: "EUR",
                validFromUtc: "2027-01-15T00:00:00Z",
                validUntilUtc: "2027-09-09T21:59:59Z",
                maxQuantity: 80,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000005",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "senda-carcavas-patones",
        title: "Senda de las Cárcavas",
        discipline: "trail",
        status: "CANCELLED",
        region: "Comunidad de Madrid",
        municipality: "Patones",
        locationName: "Patones de Arriba",
        startsAtUtc: "2027-03-28T08:00:00Z",
        registrationClosesAtUtc: "2027-03-25T22:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Reembolso íntegro procesado a los inscritos previos.",
        safetySummary: "Suspendida por seguridad del firme tras lluvias.",
        regulationSummary: "Prueba cancelada preventivamente por acondicionamiento de senderos.",
        cancellationPolicySummary:
          "Reembolso automático del 100 % aplicado a todas las inscripciones confirmadas.",
        publicContactEmail: "carcavas@oak-demo.invalid",
        privateOpsNote: "Reembolsos completados en Stripe test.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000006",
            name: "Trail 16K",
            distanceMeters: 16000,
            elevationGainMeters: 640,
            level: "MEDIO",
            timeLimitMinutes: 210,
            capacityLimit: 120,
            reservedCount: 0,
            remainingSpots: 120,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000007",
                label: "General",
                amountCents: 2500,
                managementFeeCents: 150,
                totalCents: 2650,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-03-25T22:59:59Z",
                maxQuantity: 120,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000006",
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "trail-pedriza-sur-manzanares",
        title: "Trail La Pedriza Sur",
        discipline: "trail",
        status: "COMPLETED",
        region: "Comunidad de Madrid",
        municipality: "Manzanares el Real",
        locationName: "Canto Cochino",
        startsAtUtc: "2026-09-20T07:30:00Z",
        registrationClosesAtUtc: "2026-09-17T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Edición 2026 finalizada sin incidencias.",
        safetySummary: "Cobertura completa de montaña realizada.",
        regulationSummary:
          "Edición completada con control medioambiental en accesos de la Pedriza.",
        cancellationPolicySummary: "Evento finalizado; periodo de reclamaciones cerrado.",
        publicContactEmail: "pedriza-sur@oak-demo.invalid",
        privateOpsNote: "Cierre de acta operativa completado.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000007",
            name: "Granito 17K",
            distanceMeters: 17000,
            elevationGainMeters: 720,
            level: "MEDIO",
            timeLimitMinutes: 220,
            capacityLimit: 200,
            reservedCount: 184,
            remainingSpots: 16,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000008",
                label: "General",
                amountCents: 2700,
                managementFeeCents: 150,
                totalCents: 2850,
                currency: "EUR",
                validFromUtc: "2026-06-01T00:00:00Z",
                validUntilUtc: "2026-09-17T21:59:59Z",
                maxQuantity: 200,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000007",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "media-parque-alhondiga-getafe",
        title: "Media Parque Alhóndiga",
        discipline: "running",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "Getafe",
        locationName: "Parque de la Alhóndiga",
        startsAtUtc: "2027-04-11T07:30:00Z",
        registrationClosesAtUtc: "2027-04-08T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary:
          "Guardarropa gratuito, avituallamiento cada 5 km y camiseta conmemorativa.",
        safetySummary: "Circuito accesible sin barreras y ambulancia en zona central.",
        regulationSummary:
          "Circuito mixto homologado con cajones por ritmo estimado y cronometraje por chip.",
        cancellationPolicySummary: "Cambio de modalidad disponible hasta 7 días antes del inicio.",
        publicContactEmail: "alhondiga@oak-demo.invalid",
        privateOpsNote: "Coordinar vallas en entrada sur del lago.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000008",
            name: "10K Urbano",
            distanceMeters: 10000,
            elevationGainMeters: 45,
            level: "INICIACION",
            timeLimitMinutes: 90,
            capacityLimit: 300,
            reservedCount: 142,
            remainingSpots: 158,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000009",
                label: "Anticipada",
                amountCents: 1400,
                managementFeeCents: 100,
                totalCents: 1500,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-01-31T22:59:59Z",
                maxQuantity: 150,
              },
              {
                id: "60000000-0000-4000-8000-000000000010",
                label: "General",
                amountCents: 1800,
                managementFeeCents: 100,
                totalCents: 1900,
                currency: "EUR",
                validFromUtc: "2027-02-01T00:00:00Z",
                validUntilUtc: "2027-04-08T21:59:59Z",
                maxQuantity: 150,
              },
            ],
          },
          {
            id: "50000000-0000-4000-8000-000000000009",
            name: "21K Mixto",
            distanceMeters: 21097,
            elevationGainMeters: 110,
            level: "MEDIO",
            timeLimitMinutes: 165,
            capacityLimit: 250,
            reservedCount: 118,
            remainingSpots: 132,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000011",
                label: "General",
                amountCents: 2300,
                managementFeeCents: 150,
                totalCents: 2450,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-04-08T21:59:59Z",
                maxQuantity: 250,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000008",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "encuentro-atletico-henares-alcala",
        title: "Encuentro Atlético del Henares",
        discipline: "running",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "Alcalá de Henares",
        locationName: "Parque O'Donnell y Recinto Amurallado",
        startsAtUtc: "2027-05-16T08:00:00Z",
        registrationClosesAtUtc: "2027-05-14T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Inscripción gratuita comunitaria con seguro y avituallamiento en meta.",
        safetySummary: "Recorrido llano apto para iniciación y acompañamiento a ritmo libre.",
        regulationSummary:
          "Jornada abierta sin coste de inscripción orientada a iniciación y participación comunitaria.",
        cancellationPolicySummary:
          "Baja gratuita desde el perfil para liberar plaza en caso de no asistencia.",
        publicContactEmail: "henares-5k@oak-demo.invalid",
        privateOpsNote: "Sin pasarela Stripe al ser 0,00 EUR.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000010",
            name: "Circuito Popular 5K",
            distanceMeters: 5000,
            elevationGainMeters: 20,
            level: "INICIACION",
            timeLimitMinutes: 60,
            capacityLimit: 400,
            reservedCount: 175,
            remainingSpots: 225,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000012",
                label: "Inscripción Gratuita Comunitaria",
                amountCents: 0,
                managementFeeCents: 0,
                totalCents: 0,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-05-14T21:59:59Z",
                maxQuantity: 400,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000009",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "nocturna-polvoranca-leganes",
        title: "Nocturna de Polvoranca 6K",
        discipline: "running",
        status: "PUBLISHED",
        region: "Comunidad de Madrid",
        municipality: "Leganés",
        locationName: "Parque de Polvoranca",
        startsAtUtc: "2027-06-19T19:30:00Z",
        registrationClosesAtUtc: "2027-06-17T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Pulsera reflectante, avituallamiento final y guardarropa.",
        safetySummary: "Caminos iluminados con voluntariado en cruces.",
        regulationSummary:
          "Salida al atardecer por caminos compactados iluminados; frontal opcional recomendado.",
        cancellationPolicySummary: "Reembolso completo hasta 7 días antes de la fecha del evento.",
        publicContactEmail: "polvoranca@oak-demo.invalid",
        privateOpsNote: "Revisar generadores de arco de meta a las 18:00.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000011",
            name: "6K Parque Polvoranca",
            distanceMeters: 6000,
            elevationGainMeters: 35,
            level: "INICIACION",
            timeLimitMinutes: 65,
            capacityLimit: 250,
            reservedCount: 95,
            remainingSpots: 155,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000013",
                label: "Única",
                amountCents: 1500,
                managementFeeCents: 100,
                totalCents: 1600,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-06-17T21:59:59Z",
                maxQuantity: 250,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000010",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "carrera-jardines-tajo-aranjuez",
        title: "Carrera Jardines del Tajo",
        discipline: "running",
        status: "DRAFT",
        region: "Comunidad de Madrid",
        municipality: "Aranjuez",
        locationName: "Sotos Históricos de Aranjuez",
        startsAtUtc: "2027-06-06T07:30:00Z",
        registrationClosesAtUtc: "2027-06-03T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Avituallamiento en km 5 y km 10.",
        safetySummary: "Borrador pendiente de plan de protección civil.",
        regulationSummary: "Borrador pendiente de autorización de paso por paseos arbolados.",
        cancellationPolicySummary:
          "Condiciones de devolución pendientes de cierre previo a publicación.",
        publicContactEmail: "aranjuez@oak-demo.invalid",
        privateOpsNote: "Esperando respuesta de Patrimonio.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000012",
            name: "15K Sotos Históricos",
            distanceMeters: 15000,
            elevationGainMeters: 60,
            level: "MEDIO",
            timeLimitMinutes: 120,
            capacityLimit: 220,
            reservedCount: 0,
            remainingSpots: 220,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000014",
                label: "Borrador",
                amountCents: 1900,
                managementFeeCents: 100,
                totalCents: 2000,
                currency: "EUR",
                validFromUtc: "2027-01-10T00:00:00Z",
                validUntilUtc: "2027-06-03T21:59:59Z",
                maxQuantity: 220,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000011",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "10k-parque-central-tres-cantos",
        title: "10K Parque Central Tres Cantos",
        discipline: "running",
        status: "CLOSED",
        region: "Comunidad de Madrid",
        municipality: "Tres Cantos",
        locationName: "Parque Central de Tres Cantos",
        startsAtUtc: "2027-03-14T08:30:00Z",
        registrationClosesAtUtc: "2027-03-11T22:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Inscripción cerrada; entrega de dorsales presenciales el sábado.",
        safetySummary: "Cobertura sanitaria completa en zona de salida.",
        regulationSummary: "Plazo de inscripción cerrado tras preparación de cajones.",
        cancellationPolicySummary: "Plazo de cambios o bajas cerrado.",
        publicContactEmail: "trescantos@oak-demo.invalid",
        privateOpsNote: "Listados finales exportados.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000013",
            name: "10K Asfalto y Pinar",
            distanceMeters: 10000,
            elevationGainMeters: 85,
            level: "MEDIO",
            timeLimitMinutes: 90,
            capacityLimit: 300,
            reservedCount: 280,
            remainingSpots: 20,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000015",
                label: "Cierre de plazo",
                amountCents: 1700,
                managementFeeCents: 100,
                totalCents: 1800,
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2027-03-11T22:59:59Z",
                maxQuantity: 300,
              },
            ],
          },
        ],
      },
      {
        id: "40000000-0000-4000-8000-000000000012",
        organizationId: "10000000-0000-4000-8000-000000000002",
        slug: "carrera-camino-santiago-colmenar",
        title: "Carrera Camino de Santiago Colmenar",
        discipline: "running",
        status: "COMPLETED",
        region: "Comunidad de Madrid",
        municipality: "Colmenar Viejo",
        locationName: "Dehesa de Navalvillar",
        startsAtUtc: "2026-10-18T08:00:00Z",
        registrationClosesAtUtc: "2026-10-15T21:59:59Z",
        timezone: "Europe/Madrid",
        includesSummary: "Prueba completada con éxito en octubre de 2026.",
        safetySummary: "Cobertura completada sin incidentes.",
        regulationSummary:
          "Edición celebrada en vía pecuaria y pista firme con tiempos publicados.",
        cancellationPolicySummary: "Evento finalizado; inscripciones cerradas.",
        publicContactEmail: "colmenar-12k@oak-demo.invalid",
        privateOpsNote: "Cerrado para métricas de trayectoria.",
        modalities: [
          {
            id: "50000000-0000-4000-8000-000000000014",
            name: "12K Vía Verde",
            distanceMeters: 12000,
            elevationGainMeters: 140,
            level: "INICIACION",
            timeLimitMinutes: 105,
            capacityLimit: 260,
            reservedCount: 230,
            remainingSpots: 30,
            priceTiers: [
              {
                id: "60000000-0000-4000-8000-000000000016",
                label: "General",
                amountCents: 2000,
                managementFeeCents: 150,
                totalCents: 2150,
                currency: "EUR",
                validFromUtc: "2026-07-01T00:00:00Z",
                validUntilUtc: "2026-10-15T21:59:59Z",
                maxQuantity: 260,
              },
            ],
          },
        ],
      },
    ],
    favouritesByUser: [
      {
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000002",
      },
      {
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000007",
      },
    ],
    registrations: [
      {
        id: "70000000-0000-4000-8000-000000000001",
        registrationCode: "OAK-DEMO-2026-0001",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000006",
        eventModalityId: "50000000-0000-4000-8000-000000000007",
        priceTierId: "60000000-0000-4000-8000-000000000008",
        status: "CONFIRMED",
        paymentStatus: "SUCCEEDED",
        unitAmountCents: 2700,
        feeCents: 150,
        totalCents: 2850,
        currency: "EUR",
        confirmedAtUtc: "2026-08-20T10:04:00Z",
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "Grupo Demo Montaña Madrid",
      },
      {
        id: "70000000-0000-4000-8000-000000000002",
        registrationCode: "OAK-DEMO-2026-0002",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000012",
        eventModalityId: "50000000-0000-4000-8000-000000000014",
        priceTierId: "60000000-0000-4000-8000-000000000016",
        status: "CONFIRMED",
        paymentStatus: "SUCCEEDED",
        unitAmountCents: 2000,
        feeCents: 150,
        totalCents: 2150,
        currency: "EUR",
        confirmedAtUtc: "2026-09-25T16:23:00Z",
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "Grupo Demo Montaña Madrid",
      },
      {
        id: "70000000-0000-4000-8000-000000000003",
        registrationCode: "OAK-DEMO-2027-0003",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000001",
        eventModalityId: "50000000-0000-4000-8000-000000000001",
        priceTierId: "60000000-0000-4000-8000-000000000001",
        status: "CONFIRMED",
        paymentStatus: "SUCCEEDED",
        unitAmountCents: 2200,
        feeCents: 150,
        totalCents: 2350,
        currency: "EUR",
        confirmedAtUtc: "2026-11-10T11:19:00Z",
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "Grupo Demo Montaña Madrid",
      },
      {
        id: "70000000-0000-4000-8000-000000000004",
        registrationCode: "OAK-DEMO-2027-0004",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000008",
        eventModalityId: "50000000-0000-4000-8000-000000000010",
        priceTierId: "60000000-0000-4000-8000-000000000012",
        status: "CONFIRMED",
        paymentStatus: "FREE_ZERO_EUR",
        unitAmountCents: 0,
        feeCents: 0,
        totalCents: 0,
        currency: "EUR",
        confirmedAtUtc: "2026-11-11T09:01:00Z",
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: null,
      },
      {
        id: "70000000-0000-4000-8000-000000000005",
        registrationCode: "OAK-DEMO-2027-0005",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000007",
        eventModalityId: "50000000-0000-4000-8000-000000000008",
        priceTierId: "60000000-0000-4000-8000-000000000009",
        status: "PENDING_PAYMENT",
        paymentStatus: "REQUIRES_ACTION",
        unitAmountCents: 1400,
        feeCents: 100,
        totalCents: 1500,
        currency: "EUR",
        confirmedAtUtc: null,
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "Grupo Demo Montaña Madrid",
      },
      {
        id: "70000000-0000-4000-8000-000000000006",
        registrationCode: "OAK-DEMO-2027-0006",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000009",
        eventModalityId: "50000000-0000-4000-8000-000000000011",
        priceTierId: "60000000-0000-4000-8000-000000000013",
        status: "DRAFT",
        paymentStatus: "CREATED",
        unitAmountCents: 1500,
        feeCents: 100,
        totalCents: 1600,
        currency: "EUR",
        confirmedAtUtc: null,
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: null,
      },
      {
        id: "70000000-0000-4000-8000-000000000007",
        registrationCode: "OAK-DEMO-2027-0007",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000005",
        eventModalityId: "50000000-0000-4000-8000-000000000006",
        priceTierId: "60000000-0000-4000-8000-000000000007",
        status: "REFUNDED",
        paymentStatus: "REFUNDED",
        unitAmountCents: 2500,
        feeCents: 150,
        totalCents: 2650,
        currency: "EUR",
        confirmedAtUtc: "2026-11-02T14:04:00Z",
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "Grupo Demo Montaña Madrid",
      },
      {
        id: "70000000-0000-4000-8000-000000000008",
        registrationCode: "OAK-DEMO-2027-0008",
        userId: "20000000-0000-4000-8000-000000000001",
        eventId: "40000000-0000-4000-8000-000000000007",
        eventModalityId: "50000000-0000-4000-8000-000000000009",
        priceTierId: "60000000-0000-4000-8000-000000000011",
        status: "CANCELLED",
        paymentStatus: "FAILED",
        unitAmountCents: 2300,
        feeCents: 150,
        totalCents: 2450,
        currency: "EUR",
        confirmedAtUtc: null,
        participantName: "Sofía Molina (Demo)",
        participantEmail: "atleta.historial@oak-demo.invalid",
        participantPhone: "600 112 233",
        clubOrTeam: "=CMD(demo)",
      },
    ],
    consents: [
      {
        id: "c-01",
        userId: "20000000-0000-4000-8000-000000000001",
        purpose: "ACCOUNT_PRIVACY_POLICY",
        version: "v1.0-synthetic",
        granted: true,
        actedAtUtc: "2026-08-19T18:00:00Z",
        context: "alta_cuenta",
      },
      {
        id: "c-02",
        userId: "20000000-0000-4000-8000-000000000001",
        purpose: "EVENT_REGULATION_ACCEPTANCE",
        version: "v1.0-synthetic",
        granted: true,
        actedAtUtc: "2026-11-10T11:16:00Z",
        context: "revision_inscripcion",
      },
    ],
    briefingBatches: [
      {
        id: "batch-demo-01",
        eventId: "40000000-0000-4000-8000-000000000001",
        subject: "Información de salida y recogida técnica — Trail Puentes Viejas",
        sentCount: 3,
        failedCount: 2,
        recipients: [
          {
            id: "rec-1",
            label: "Participante OAK-DEMO-2027-0003",
            idempotencyKey: "briefing:batch-demo-01:rec-1",
            status: "SENT",
          },
          {
            id: "rec-2",
            label: "Participante sintético #2",
            idempotencyKey: "briefing:batch-demo-01:rec-2",
            status: "SENT",
          },
          {
            id: "rec-3",
            label: "Participante sintético #3",
            idempotencyKey: "briefing:batch-demo-01:rec-3",
            status: "SENT",
          },
          {
            id: "rec-4",
            label: "Participante sintético #4",
            idempotencyKey: "briefing:batch-demo-01:rec-4",
            status: "FAILED",
          },
          {
            id: "rec-5",
            label: "Participante sintético #5",
            idempotencyKey: "briefing:batch-demo-01:rec-5",
            status: "FAILED",
          },
        ],
      },
    ],
    auditLogs: [
      {
        id: "aud-1",
        createdAtUtc: "2026-11-10T11:19:00Z",
        actorRole: "SYSTEM_WEBHOOK",
        action: "REGISTRATION_CONFIRMED",
        resourceId: "70000000-0000-4000-8000-000000000003",
        reason: "Pago Stripe test confirmado",
      },
    ],
  };

  const state = {
    roleKey: "ANONYMOUS",
    contentState: "normal",
    capacityOverride: "auto",
    paymentOutcome: "CONFIRMED",
    recentAuthMinutes: 5,
    simOpen: false,
    activeModal: null,
    activeFocusReturnSelector: null,
    activeProEventId: "40000000-0000-4000-8000-000000000001",
    participantsFilterModality: "",
    participantsFilterStatus: "",
    participantsPage: 1,
    events: structuredClone(INITIAL_SEED.events),
    favourites: structuredClone(INITIAL_SEED.favouritesByUser),
    registrations: structuredClone(INITIAL_SEED.registrations),
    consents: structuredClone(INITIAL_SEED.consents),
    briefingBatches: structuredClone(INITIAL_SEED.briefingBatches),
    auditLogs: structuredClone(INITIAL_SEED.auditLogs),
    draftsByEventId: new Map(),
    lastCheckoutResult: new Map(),
    lastSupportLookup: null,
    lastSupportError: "",
    lastCsvPreview: "",
    invitationRedeemed: false,
    authNotice: "",
  };

  const reducedMotionQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function formatEurCents(cents) {
    const euros = Number(cents || 0) / 100;
    return `${euros.toLocaleString("es-ES", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} EUR`;
  }

  function formatDateTimeMadrid(isoUtc) {
    const dt = new Date(isoUtc);
    if (Number.isNaN(dt.getTime())) {
      return "Fecha no disponible";
    }
    const formatted = new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(dt);
    return `${formatted} (Europe/Madrid)`;
  }

  function formatDateShortMadrid(isoUtc) {
    const dt = new Date(isoUtc);
    if (Number.isNaN(dt.getTime())) {
      return "-";
    }
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(dt);
  }

  function formatDistanceKm(meters) {
    const km = Number(meters || 0) / 1000;
    return `${km.toLocaleString("es-ES", { maximumFractionDigits: 2 })} km`;
  }

  function getActiveAccount() {
    const found = INITIAL_SEED.accounts.find((acc) => acc.key === state.roleKey);
    return found || INITIAL_SEED.accounts.at(0);
  }

  function getOrganizationById(orgId) {
    return INITIAL_SEED.organizations.find((o) => o.id === orgId) || null;
  }

  function getActivePriceTier(modality) {
    const active = modality.priceTiers.find((tier) => {
      const from = Date.parse(tier.validFromUtc);
      const until = Date.parse(tier.validUntilUtc);
      return REFERENCE_NOW_MS >= from && REFERENCE_NOW_MS <= until;
    });
    return active || modality.priceTiers.at(0);
  }

  function getEffectiveRemainingSpots(event, modality) {
    if (state.capacityOverride === "agotado") {
      return 0;
    }
    if (state.capacityOverride === "ultimas") {
      return 1;
    }
    if (state.capacityOverride === "disponible") {
      return Math.max(modality.remainingSpots, 18);
    }
    return modality.remainingSpots;
  }

  function getEffectiveEventStatus(event) {
    if (state.capacityOverride === "cerrado" && event.status === "PUBLISHED") {
      return "CLOSED";
    }
    return event.status;
  }

  function isEventOpenForPublicDiscovery(event) {
    return (
      event.status === "PUBLISHED" && Date.parse(event.registrationClosesAtUtc) > REFERENCE_NOW_MS
    );
  }

  function isFavourite(eventId) {
    const account = getActiveAccount();
    if (!account.id) {
      return false;
    }
    return state.favourites.some((fav) => fav.userId === account.id && fav.eventId === eventId);
  }

  function toggleFavouriteForCurrentUser(eventId) {
    const account = getActiveAccount();
    if (!account.id) {
      return false;
    }
    const existingIndex = state.favourites.findIndex(
      (fav) => fav.userId === account.id && fav.eventId === eventId,
    );
    if (existingIndex >= 0) {
      state.favourites.splice(existingIndex, 1);
      announcePolite("Reto retirado de favoritos.");
      return false;
    }
    state.favourites.push({ userId: account.id, eventId });
    announcePolite("Reto guardado en favoritos.");
    return true;
  }

  function announcePolite(message) {
    const el = document.getElementById("oak-live-polite");
    if (el) {
      el.textContent = "";
      window.setTimeout(() => {
        el.textContent = message;
      }, 20);
    }
  }

  function announceAssertive(message) {
    const el = document.getElementById("oak-live-assertive");
    if (el) {
      el.textContent = "";
      window.setTimeout(() => {
        el.textContent = message;
      }, 20);
    }
  }

  function validateReturnTo(raw) {
    if (!raw || typeof raw !== "string") {
      return null;
    }
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (
      !decoded.startsWith("/") ||
      decoded.startsWith("//") ||
      decoded.includes("\\") ||
      decoded.includes("..")
    ) {
      return null;
    }
    const lower = decoded.toLowerCase();
    if (
      lower.includes("%2f%2f") ||
      lower.includes("%5c") ||
      /^[a-z][a-z0-9+.-]*:/i.test(decoded) ||
      /[\u0000-\u001f]/.test(decoded)
    ) {
      return null;
    }
    const pathOnly = decoded.split("?").at(0) || "";
    if (pathOnly.includes("@")) {
      return null;
    }
    if (
      pathOnly === "/entrar" ||
      pathOnly === "/registro" ||
      pathOnly === "/recuperar-acceso" ||
      pathOnly.startsWith("/api/")
    ) {
      return null;
    }
    const qMark = decoded.indexOf("?");
    const cleanPath = qMark >= 0 ? decoded.slice(0, qMark) : decoded;
    const cleanQuery = qMark >= 0 ? decoded.slice(qMark + 1) : "";
    if (cleanQuery.length > 0 && !/^[a-zA-Z0-9_=&%.-]+$/.test(cleanQuery)) {
      return null;
    }
    const segs = cleanPath.split("/").filter(Boolean);
    const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    const isSlug = (s) => /^[a-z0-9-]+$/.test(s);
    const first = segs.at(0) || "";
    const second = segs.at(1) || "";
    const third = segs.at(2) || "";
    const fourth = segs.at(3) || "";

    let allowed = false;
    if (segs.length === 0) {
      allowed = true;
    } else if (segs.length === 1) {
      allowed = ["explorar", "mis-retos", "trayectoria", "perfil", "pro", "soporte"].includes(
        first,
      );
    } else if (segs.length === 2) {
      allowed =
        (first === "retos" && isSlug(second)) ||
        (first === "mis-retos" && second === "favoritos") ||
        (first === "pro" && second === "eventos");
    } else if (segs.length === 3) {
      allowed =
        (first === "inscripciones" &&
          isUuid(second) &&
          ["modalidad", "datos", "revision", "pago", "resultado"].includes(third)) ||
        (first === "pro" && second === "eventos" && (third === "nuevo" || isUuid(third)));
    } else if (segs.length === 4) {
      allowed =
        first === "pro" &&
        second === "eventos" &&
        isUuid(third) &&
        ["participantes", "comunicaciones", "analitica"].includes(fourth);
    }

    if (!allowed) {
      return null;
    }
    return decoded;
  }

  function parseRoute() {
    const rawHash = window.location.hash || "#/";
    const withoutHash = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
    if (withoutHash === "contenido-principal") {
      return { path: "/", query: new URLSearchParams() };
    }
    const qIndex = withoutHash.indexOf("?");
    const rawPath = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;
    const rawQuery = qIndex >= 0 ? withoutHash.slice(qIndex + 1) : "";
    const cleanPath = rawPath === "" ? "/" : rawPath;
    return {
      path: cleanPath,
      query: new URLSearchParams(rawQuery),
    };
  }

  function navigateTo(hashPath) {
    const normalized = hashPath.startsWith("#") ? hashPath : `#${hashPath}`;
    if (window.location.hash === normalized) {
      renderApp();
    } else {
      window.location.hash = normalized;
    }
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      if (props.className) {
        node.className = props.className;
      }
      if (props.id) {
        node.id = props.id;
      }
      if (props.text !== undefined) {
        node.textContent = String(props.text);
      }
      if (props.type) {
        node.setAttribute("type", props.type);
      }
      if (props.href !== undefined) {
        node.setAttribute("href", props.href);
      }
      if (props.htmlFor) {
        node.setAttribute("for", props.htmlFor);
      }
      if (props.name) {
        node.setAttribute("name", props.name);
      }
      if (props.value !== undefined) {
        if (tag === "input" || tag === "select" || tag === "textarea") {
          node.value = String(props.value);
        } else {
          node.setAttribute("value", String(props.value));
        }
      }
      if (props.checked !== undefined) {
        node.checked = Boolean(props.checked);
      }
      if (props.disabled) {
        node.disabled = true;
        node.setAttribute("aria-disabled", "true");
      }
      if (props.readOnly) {
        node.readOnly = true;
      }
      if (props.required) {
        node.required = true;
        node.setAttribute("aria-required", "true");
      }
      if (props.role) {
        node.setAttribute("role", props.role);
      }
      if (props.tabIndex !== undefined) {
        node.setAttribute("tabindex", String(props.tabIndex));
      }
      if (props.attrs instanceof Map) {
        for (const [k, v] of props.attrs.entries()) {
          if (v !== null && v !== undefined) {
            node.setAttribute(k, String(v));
          }
        }
      }
      if (typeof props.onClick === "function") {
        node.addEventListener("click", props.onClick);
      }
      if (typeof props.onChange === "function") {
        node.addEventListener("change", props.onChange);
      }
      if (typeof props.onSubmit === "function") {
        node.addEventListener("submit", props.onSubmit);
      }
    }
    for (const child of children) {
      if (child === null || child === undefined || child === false) {
        continue;
      }
      if (Array.isArray(child)) {
        for (const nested of child) {
          if (nested !== null && nested !== undefined && nested !== false) {
            node.append(nested instanceof Node ? nested : document.createTextNode(String(nested)));
          }
        }
      } else {
        node.append(child instanceof Node ? child : document.createTextNode(String(child)));
      }
    }
    return node;
  }

  function svgEl(tag, attrsMap, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrsMap instanceof Map) {
      for (const [k, v] of attrsMap.entries()) {
        node.setAttribute(k, String(v));
      }
    }
    for (const child of children) {
      if (child) {
        node.append(child);
      }
    }
    return node;
  }

  function createIcon(name, size = 20, filled = false) {
    const svg = svgEl(
      "svg",
      new Map([
        ["viewBox", "0 0 24 24"],
        ["width", String(size)],
        ["height", String(size)],
        ["fill", filled ? "currentColor" : "none"],
        ["stroke", "currentColor"],
        ["stroke-width", "2"],
        ["stroke-linecap", "round"],
        ["stroke-linejoin", "round"],
        ["aria-hidden", "true"],
        ["focusable", "false"],
      ]),
    );
    if (name === "loader" && !isReducedMotion()) {
      svg.setAttribute("class", "oak-icon-spin");
    }

    const p = (d) => svgEl("path", new Map([["d", d]]));
    const c = (cx, cy, r) =>
      svgEl(
        "circle",
        new Map([
          ["cx", String(cx)],
          ["cy", String(cy)],
          ["r", String(r)],
        ]),
      );
    const r = (x, y, w, h, rx) =>
      svgEl(
        "rect",
        new Map([
          ["x", String(x)],
          ["y", String(y)],
          ["width", String(w)],
          ["height", String(h)],
          ["rx", String(rx || 2)],
        ]),
      );

    switch (name) {
      case "home":
        svg.append(p("M3 10.5 12 3l9 7.5"), p("M5 9.5V21h14V9.5"), p("M9 21v-6h6v6"));
        break;
      case "compass":
        svg.append(c(12, 12, 10), p("m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z"));
        break;
      case "search":
        svg.append(c(11, 11, 7), p("m20 20-3.5-3.5"));
        break;
      case "flag":
        svg.append(p("M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"), p("M4 22v-7"));
        break;
      case "trending-up":
        svg.append(p("m22 7-8.5 8.5-5-5L2 17"), p("M16 7h6v6"));
        break;
      case "user":
        svg.append(c(12, 8, 4), p("M4 21a8 8 0 0 1 16 0"));
        break;
      case "layout-dashboard":
        svg.append(r(3, 3, 7, 9, 1), r(14, 3, 7, 5, 1), r(14, 12, 7, 9, 1), r(3, 16, 7, 5, 1));
        break;
      case "calendar-days":
      case "calendar":
        svg.append(r(3, 4, 18, 18, 2), p("M16 2v4"), p("M8 2v4"), p("M3 10h18"));
        break;
      case "users":
        svg.append(
          c(9, 7, 4),
          p("M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"),
          p("M16 3.13a4 4 0 0 1 0 7.75"),
          p("M21 21v-2a4 4 0 0 0-3-3.85"),
        );
        break;
      case "mail":
        svg.append(r(2, 4, 20, 16, 2), p("m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"));
        break;
      case "bar-chart":
        svg.append(p("M3 3v18h18"), p("M18 17V9"), p("M13 17V5"), p("M8 17v-3"));
        break;
      case "heart":
        svg.append(
          p(
            "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z",
          ),
        );
        break;
      case "sliders":
        svg.append(
          p("M4 21v-7"),
          p("M4 10V3"),
          p("M12 21v-9"),
          p("M12 8V3"),
          p("M20 21v-5"),
          p("M20 12V3"),
          p("M1 14h6"),
          p("M9 8h6"),
          p("M17 16h6"),
        );
        break;
      case "close":
        svg.append(p("M18 6 6 18"), p("m6 6 12 12"));
        break;
      case "chevron-right":
        svg.append(p("m9 18 6-6-6-6"));
        break;
      case "chevron-left":
        svg.append(p("m15 18-6-6 6-6"));
        break;
      case "download":
        svg.append(
          p("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"),
          p("m7 10 5 5 5-5"),
          p("M12 15V3"),
        );
        break;
      case "rotate-cw":
        svg.append(p("M21 12a9 9 0 1 1-2.64-6.36"), p("M21 3v6h-6"));
        break;
      case "map-pin":
        svg.append(p("M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"), c(12, 10, 3));
        break;
      case "mountain":
        svg.append(p("m8 3 4 8 5-5 5 15H2L8 3z"));
        break;
      case "check-circle":
        svg.append(c(12, 12, 10), p("m9 12 2 2 4-4"));
        break;
      case "alert-triangle":
        svg.append(
          p("m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"),
          p("M12 9v4"),
          p("M12 17h.01"),
        );
        break;
      case "alert-circle":
        svg.append(c(12, 12, 10), p("M12 8v4"), p("M12 16h.01"));
        break;
      case "lock":
        svg.append(r(3, 11, 18, 11, 2), p("M7 11V7a5 5 0 0 1 10 0v4"));
        break;
      case "info":
        svg.append(c(12, 12, 10), p("M12 16v-4"), p("M12 8h.01"));
        break;
      case "loader":
        svg.append(p("M21 12a9 9 0 1 1-6.219-8.56"));
        break;
      case "wifi-off":
        svg.append(
          p("M2 2 22 22"),
          p("M8.5 16.5a5 5 0 0 1 7 0"),
          p("M5 12.859a10 10 0 0 1 5.17-2.69"),
          p("M10.71 5.05A16 16 0 0 1 22.58 9"),
          p("M1.42 9a15.91 15.91 0 0 1 4.7-2.88"),
          p("M12 20h.01"),
        );
        break;
      case "image-plus":
        svg.append(r(3, 3, 18, 18, 2), c(9, 9, 2), p("m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"));
        break;
      case "eye":
        svg.append(p("M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"), c(12, 12, 3));
        break;
      case "menu":
        svg.append(p("M4 6h16"), p("M4 12h16"), p("M4 18h16"));
        break;
      case "shield":
        svg.append(p("M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"));
        break;
      default:
        svg.append(c(12, 12, 9));
        break;
    }
    return svg;
  }

  function createBrandMark() {
    return svgEl(
      "svg",
      new Map([
        ["viewBox", "0 0 40 40"],
        ["width", "32"],
        ["height", "32"],
        ["fill", "none"],
        ["aria-hidden", "true"],
        ["focusable", "false"],
      ]),
      svgEl(
        "circle",
        new Map([
          ["cx", "20"],
          ["cy", "20"],
          ["r", "16"],
          ["stroke", "#EADCC5"],
          ["stroke-width", "3.2"],
        ]),
      ),
      svgEl(
        "circle",
        new Map([
          ["cx", "20"],
          ["cy", "20"],
          ["r", "9"],
          ["stroke", "#B7F34A"],
          ["stroke-width", "2.6"],
        ]),
      ),
      svgEl(
        "path",
        new Map([
          ["d", "M29 6.5a16 16 0 0 1 6.5 7"],
          ["stroke", "#FF6B35"],
          ["stroke-width", "3.2"],
          ["stroke-linecap", "round"],
        ]),
      ),
    );
  }

  function createTopographicSvg(variant) {
    const strokeAccent = variant === "trail" ? "#B7F34A" : "#28B7E9";
    return svgEl(
      "svg",
      new Map([
        ["viewBox", "0 0 400 225"],
        ["width", "400"],
        ["height", "225"],
        ["fill", "none"],
        ["aria-hidden", "true"],
        ["focusable", "false"],
      ]),
      svgEl(
        "rect",
        new Map([
          ["width", "400"],
          ["height", "225"],
          ["fill", "#08291F"],
        ]),
      ),
      svgEl(
        "path",
        new Map([
          ["d", "M-20 185C55 130 120 200 205 140c70-50 135 20 215-45"],
          ["stroke", strokeAccent],
          ["stroke-width", "2.2"],
          ["stroke-opacity", "0.75"],
        ]),
      ),
      svgEl(
        "path",
        new Map([
          ["d", "M-20 135C70 95 140 165 225 100c75-58 125 5 195-52"],
          ["stroke", "#EADCC5"],
          ["stroke-width", "1.6"],
          ["stroke-opacity", "0.4"],
        ]),
      ),
      svgEl(
        "path",
        new Map([
          ["d", "M10 85C95 55 155 115 245 60c65-40 115 10 175-30"],
          ["stroke", "#FF6B35"],
          ["stroke-width", "2.4"],
          ["stroke-dasharray", "7 5"],
        ]),
      ),
      svgEl(
        "circle",
        new Map([
          ["cx", "325"],
          ["cy", "68"],
          ["r", "6"],
          ["fill", "#FF6B35"],
        ]),
      ),
    );
  }

  function createStatusBadge(tone, iconName, text) {
    let toneClass = "oak-badge-info";
    switch (tone) {
      case "success":
        toneClass = "oak-badge-success";
        break;
      case "warning":
        toneClass = "oak-badge-warning";
        break;
      case "danger":
        toneClass = "oak-badge-danger";
        break;
      case "disabled":
        toneClass = "oak-badge-disabled";
        break;
      case "brand":
        toneClass = "oak-badge-brand";
        break;
      default:
        toneClass = "oak-badge-info";
        break;
    }
    return el(
      "span",
      { className: `oak-badge ${toneClass}` },
      createIcon(iconName, 16),
      el("span", { text }),
    );
  }

  function createAlert(tone, title, bodyText, actionNode) {
    let alertClass = "oak-alert-info";
    let iconName = "info";
    switch (tone) {
      case "success":
        alertClass = "oak-alert-success";
        iconName = "check-circle";
        break;
      case "warning":
        alertClass = "oak-alert-warning";
        iconName = "alert-triangle";
        break;
      case "danger":
        alertClass = "oak-alert-danger";
        iconName = "alert-circle";
        break;
      default:
        alertClass = "oak-alert-info";
        iconName = "info";
        break;
    }
    const roleAttr = tone === "danger" ? "alert" : "status";
    return el(
      "div",
      { className: `oak-alert ${alertClass}`, role: roleAttr },
      el(
        "div",
        { className: "oak-alert-head" },
        createIcon(iconName, 20),
        el("span", { text: title }),
      ),
      bodyText ? el("p", { text: bodyText }) : null,
      actionNode || null,
    );
  }

  function createBreadcrumbs(items) {
    const ol = el("ol", { className: "oak-breadcrumbs-list" });
    for (const [idx, item] of items.entries()) {
      const isLast = idx === items.length - 1;
      const li = el("li", { className: "oak-breadcrumbs-item" });
      if (isLast || !item.href) {
        li.append(
          el("span", {
            text: item.label,
            attrs: new Map([["aria-current", "page"]]),
          }),
        );
      } else {
        li.append(
          el("a", {
            className: "oak-breadcrumb-link",
            href: item.href,
            text: item.label,
          }),
          createIcon("chevron-right", 16),
        );
      }
      ol.append(li);
    }
    return el(
      "nav",
      {
        className: "oak-breadcrumbs",
        attrs: new Map([["aria-label", "Ruta de migas de pan"]]),
      },
      ol,
    );
  }

  function createFormErrorSummary(errors, summaryId) {
    if (!errors || errors.length === 0) {
      return null;
    }
    const list = el("ul", { className: "oak-stack" });
    for (const err of errors) {
      const link = el("a", {
        className: "oak-error-link",
        href: `#${err.fieldId}`,
        text: err.message,
        onClick: (ev) => {
          ev.preventDefault();
          const target = document.getElementById(err.fieldId);
          if (target) {
            target.focus();
          }
        },
      });
      list.append(el("li", null, link));
    }
    return el(
      "div",
      {
        id: summaryId,
        className: "oak-alert oak-alert-danger",
        role: "region",
        tabIndex: -1,
        attrs: new Map([["aria-labelledby", `${summaryId}-title`]]),
      },
      el(
        "div",
        { id: `${summaryId}-title`, className: "oak-alert-head" },
        createIcon("alert-circle", 20),
        el("span", {
          text: `Hay ${errors.length} campo(s) por revisar antes de continuar`,
        }),
      ),
      list,
    );
  }

  function getEventBadgeInfo(event) {
    const status = getEffectiveEventStatus(event);
    const minSpots = event.modalities.reduce(
      (acc, mod) => Math.max(acc, getEffectiveRemainingSpots(event, mod)),
      0,
    );
    if (status === "CANCELLED") {
      return { tone: "danger", icon: "alert-circle", text: "Prueba cancelada" };
    }
    if (status === "CLOSED") {
      return { tone: "disabled", icon: "lock", text: "Inscripciones cerradas" };
    }
    if (status === "COMPLETED") {
      return { tone: "brand", icon: "check-circle", text: "Prueba finalizada" };
    }
    if (status === "DRAFT") {
      return { tone: "warning", icon: "alert-triangle", text: "Borrador privado" };
    }
    if (minSpots === 0) {
      return { tone: "disabled", icon: "lock", text: "Plazas agotadas" };
    }
    if (minSpots === 1) {
      return { tone: "warning", icon: "alert-triangle", text: "Última plaza disponible" };
    }
    return { tone: "success", icon: "check-circle", text: "Plazas disponibles" };
  }

  function getMinPriceText(event) {
    let minCents = Number.POSITIVE_INFINITY;
    for (const mod of event.modalities) {
      const tier = getActivePriceTier(mod);
      if (tier && tier.totalCents < minCents) {
        minCents = tier.totalCents;
      }
    }
    if (!Number.isFinite(minCents)) {
      return "Consultar tarifas";
    }
    if (minCents === 0) {
      return "Gratuita (0,00 EUR)";
    }
    return `Desde ${formatEurCents(minCents)}`;
  }

  function createFavouriteButton(event, focusId) {
    const saved = isFavourite(event.id);
    const btn = el(
      "button",
      {
        type: "button",
        className: "oak-fav-btn",
        attrs: new Map([
          ["aria-pressed", saved ? "true" : "false"],
          [
            "aria-label",
            saved ? `Quitar ${event.title} de favoritos` : `Guardar ${event.title} en favoritos`,
          ],
          ["data-focus-id", focusId],
        ]),
        onClick: () => {
          const account = getActiveAccount();
          if (account.platformRole === "ANONYMOUS") {
            const current = parseRoute();
            const originPath =
              current.path === "/"
                ? "/"
                : `${current.path}${current.query.toString() ? `?${current.query.toString()}` : ""}`;
            const returnPayload = `${originPath}${originPath.includes("?") ? "&" : "?"}intent=fav&eventId=${event.id}`;
            navigateTo(`#/entrar?returnTo=${encodeURIComponent(returnPayload)}`);
            return;
          }
          toggleFavouriteForCurrentUser(event.id);
          renderApp();
          const restored = document.querySelector(`[data-focus-id="${focusId}"]`);
          if (restored instanceof HTMLElement) {
            restored.focus();
          }
        },
      },
      createIcon("heart", 18, saved),
      el("span", { text: saved ? "Guardado en favoritos" : "Guardar reto" }),
    );
    return btn;
  }

  function createEventCard(event, indexPrefix) {
    const badgeInfo = getEventBadgeInfo(event);
    const firstMod = event.modalities.at(0);
    const maxDist = event.modalities.reduce((m, mod) => Math.max(m, mod.distanceMeters), 0);
    const minDist = event.modalities.reduce((m, mod) => Math.min(m, mod.distanceMeters), maxDist);
    const distLabel =
      minDist === maxDist
        ? formatDistanceKm(minDist)
        : `${formatDistanceKm(minDist)} - ${formatDistanceKm(maxDist)}`;
    const elev =
      firstMod && event.discipline === "trail" ? ` · +${firstMod.elevationGainMeters} m` : "";
    const partial = state.contentState === "partial";

    const card = el(
      "article",
      { className: "oak-event-card" },
      el(
        "div",
        { className: "oak-card-media" },
        createTopographicSvg(event.discipline),
        el("span", {
          className: "oak-card-media-label",
          text: `${event.discipline === "trail" ? "Trail" : "Running"} · ${partial ? "FALLBACK D1-12" : "Comunidad de Madrid"}`,
        }),
      ),
      el(
        "div",
        { className: "oak-card-body" },
        el(
          "div",
          { className: "oak-row-actions" },
          createStatusBadge(badgeInfo.tone, badgeInfo.icon, badgeInfo.text),
        ),
        el("h3", { className: "oak-h3", text: event.title }),
        el(
          "ul",
          { className: "oak-card-meta-list" },
          el(
            "li",
            { className: "oak-card-meta-item" },
            createIcon("calendar", 16),
            el("span", { text: formatDateShortMadrid(event.startsAtUtc) }),
          ),
          el(
            "li",
            { className: "oak-card-meta-item" },
            createIcon("map-pin", 16),
            el("span", { text: `${event.municipality} (Madrid)` }),
          ),
          el(
            "li",
            { className: "oak-card-meta-item" },
            createIcon("mountain", 16),
            el("span", {
              text: partial
                ? `${distLabel} · Desnivel no especificado por el organizador`
                : `${distLabel}${elev} · Nivel ${firstMod ? firstMod.level : "MEDIO"}`,
            }),
          ),
        ),
        el("p", {
          className: "oak-h3",
          text: getMinPriceText(event),
        }),
      ),
      el(
        "div",
        { className: "oak-card-footer" },
        el("a", {
          className: "oak-btn oak-btn-secondary",
          href: `#/retos/${event.slug}`,
          text: `Ver ficha`,
          attrs: new Map([["aria-label", `Ver ficha de ${event.title}`]]),
        }),
        createFavouriteButton(event, `fav-card-${indexPrefix}-${event.id}`),
      ),
    );
    return card;
  }

  function renderContentStateOverride(viewName, retryAction) {
    if (state.contentState === "loading" || state.contentState === "delayed") {
      const skelGrid = el("div", { className: "oak-grid-cards" });
      for (const idx of [1, 2, 3]) {
        skelGrid.append(
          el(
            "div",
            {
              className: "oak-skeleton-card",
              attrs: new Map([
                ["aria-hidden", "true"],
                ["data-skeleton-index", String(idx)],
              ]),
            },
            el("div", { className: "oak-skeleton-media" }),
            el("div", { className: "oak-skeleton-line" }),
            el("div", { className: "oak-skeleton-line" }),
          ),
        );
      }
      return el(
        "section",
        {
          attrs: new Map([
            ["aria-busy", "true"],
            ["aria-label", "Cargando contenido"],
          ]),
        },
        state.contentState === "delayed"
          ? createAlert(
              "info",
              "Carga retardada (> 2 s) — Seguimos consultando la disponibilidad actualizada",
              "Puedes esperar unos segundos o volver al inicio sin perder tu sesión.",
              el("a", {
                className: "oak-btn oak-btn-secondary",
                href: "#/",
                text: "Volver al inicio",
              }),
            )
          : el("p", {
              className: "oak-text-canvas-sub",
              text: "Cargando pruebas en la Comunidad de Madrid...",
            }),
        skelGrid,
      );
    }

    if (state.contentState === "error") {
      return createAlert(
        "danger",
        `No hemos podido cargar ${viewName} en este momento`,
        "Tus datos siguen guardados. Puedes reintentar ahora o restablecer el estado en el Simulador D1.",
        el(
          "button",
          {
            type: "button",
            className: "oak-btn oak-btn-secondary",
            onClick: () => {
              state.contentState = "normal";
              if (typeof retryAction === "function") {
                retryAction();
              } else {
                renderApp();
              }
            },
          },
          createIcon("rotate-cw", 18),
          el("span", { text: "Reintentar" }),
        ),
      );
    }

    if (state.contentState === "offline") {
      return createAlert(
        "warning",
        "Sin conexión a internet",
        "Comprueba tu red para consultar plazas actualizadas o continuar al pago. Los formularios en curso se conservan en memoria.",
        el(
          "button",
          {
            type: "button",
            className: "oak-btn oak-btn-secondary",
            onClick: () => {
              state.contentState = "normal";
              renderApp();
            },
          },
          createIcon("wifi-off", 18),
          el("span", { text: "Reintentar conexión" }),
        ),
      );
    }

    if (state.contentState === "403") {
      return renderForbiddenView("Acceso restringido por estado simulado 403.");
    }

    if (state.contentState === "404") {
      return renderNotFoundView();
    }

    return null;
  }

  function renderForbiddenView(reason) {
    return el(
      "section",
      { className: "oak-card oak-stack" },
      createStatusBadge("danger", "lock", "Error 403 · Acceso no autorizado"),
      el("h1", { className: "oak-h1", text: "No tienes permiso para acceder a esta sección" }),
      el("p", {
        text:
          reason ||
          "Tu rol o estado de membresía actual no permite consultar ni modificar este recurso. No se han mostrado datos de otras cuentas ni organizaciones.",
      }),
      el(
        "div",
        { className: "oak-row-actions" },
        el("a", { className: "oak-btn oak-btn-primary", href: "#/", text: "Ir al inicio" }),
        el("a", {
          className: "oak-btn oak-btn-secondary",
          href: "#/explorar",
          text: "Explorar retos",
        }),
      ),
    );
  }

  function renderNotFoundView() {
    return el(
      "section",
      { className: "oak-card oak-stack" },
      createStatusBadge("warning", "alert-triangle", "Error 404 · Recurso no disponible"),
      el("h1", { className: "oak-h1", text: "No hemos encontrado esa página" }),
      el("p", {
        text: "La prueba o ruta solicitada no existe o no está publicada para consulta pública.",
      }),
      el(
        "div",
        { className: "oak-row-actions" },
        el("a", {
          className: "oak-btn oak-btn-primary",
          href: "#/explorar",
          text: "Volver a explorar retos",
        }),
        el("a", { className: "oak-btn oak-btn-secondary", href: "#/", text: "Ir al inicio" }),
      ),
    );
  }

  function renderGovernanceBar() {
    const account = getActiveAccount();
    const govBar = el("aside", {
      className: "oak-gov-bar",
      attrs: new Map([["aria-label", "Control de simulación y estado D1"]]),
    });

    const toggleBtn = el(
      "button",
      {
        type: "button",
        className: "oak-gov-toggle-btn",
        attrs: new Map([
          ["aria-expanded", state.simOpen ? "true" : "false"],
          ["aria-controls", "oak-sim-panel"],
          ["data-focus-id", "sim-toggle"],
        ]),
        onClick: () => {
          state.simOpen = !state.simOpen;
          renderApp();
        },
      },
      createIcon("sliders", 18),
      el("span", { text: state.simOpen ? "Cerrar Simulador D1" : "Simulador D1" }),
    );

    const inner = el(
      "div",
      { className: "oak-container oak-gov-bar-inner" },
      el(
        "div",
        { className: "oak-gov-summary" },
        el("span", { className: "oak-gov-tag", text: "PENDING_D1_APPROVAL" }),
        el("span", {
          text: `Prototipo pre-D1 · Rol: ${account.roleBadge} · Estado: ${state.contentState}`,
        }),
      ),
      el(
        "div",
        { className: "oak-row-actions" },
        el(
          "button",
          {
            type: "button",
            className: "oak-gov-toggle-btn",
            attrs: new Map([["data-focus-id", "d1-matrix-btn"]]),
            onClick: () => {
              state.activeModal = { type: "d1-checklist" };
              state.activeFocusReturnSelector = '[data-focus-id="d1-matrix-btn"]';
              renderApp();
            },
          },
          createIcon("info", 18),
          el("span", { text: "Checklist D1 (14)" }),
        ),
        toggleBtn,
      ),
    );
    govBar.append(inner);

    if (state.simOpen) {
      const roleSelect = el(
        "select",
        {
          id: "sim-role",
          className: "oak-select",
          onChange: (ev) => {
            state.roleKey = ev.target.value;
            renderApp();
          },
        },
        ...INITIAL_SEED.accounts.map((acc) => {
          const opt = el("option", { value: acc.key, text: acc.roleBadge });
          if (acc.key === state.roleKey) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const contentStates = [
        ["normal", "Normal (datos reales seed)"],
        ["loading", "Loading inicial (skeleton)"],
        ["delayed", "Delayed loading (> 2 s)"],
        ["empty", "Empty (sin datos)"],
        ["filtered-empty", "Filtered empty (0 coincidencias)"],
        ["partial", "Partial data (fallback topográfico)"],
        ["stale", "Stale data (frescura)"],
        ["error", "Error recuperable (Reintentar)"],
        ["403", "Error 403 (Permisos)"],
        ["404", "Error 404 (No encontrado)"],
        ["offline", "Offline / Sin conexión"],
      ];
      const stateSelect = el(
        "select",
        {
          id: "sim-state",
          className: "oak-select",
          onChange: (ev) => {
            state.contentState = ev.target.value;
            renderApp();
          },
        },
        ...contentStates.map(([val, label]) => {
          const opt = el("option", { value: val, text: label });
          if (val === state.contentState) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const cupos = [
        ["auto", "Según evento (seed real)"],
        ["disponible", "Disponible (plazas libres)"],
        ["ultimas", "Últimas plazas (1 restante)"],
        ["agotado", "Agotado (0 plazas)"],
        ["cerrado", "Cerrado (CLOSED)"],
      ];
      const capSelect = el(
        "select",
        {
          id: "sim-capacity",
          className: "oak-select",
          onChange: (ev) => {
            state.capacityOverride = ev.target.value;
            renderApp();
          },
        },
        ...cupos.map(([val, label]) => {
          const opt = el("option", { value: val, text: label });
          if (val === state.capacityOverride) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const payments = [
        ["CONFIRMED", "CONFIRMED (Stripe test OK)"],
        ["PENDING_PAYMENT", "PENDING_PAYMENT (Webhook en curso)"],
        ["FAILED", "FAILED (Tarjeta test rechazada)"],
        ["409_LAST_SLOT", "409_LAST_SLOT (Sin sobreventa)"],
      ];
      const paySelect = el(
        "select",
        {
          id: "sim-payment",
          className: "oak-select",
          onChange: (ev) => {
            state.paymentOutcome = ev.target.value;
            renderApp();
          },
        },
        ...payments.map(([val, label]) => {
          const opt = el("option", { value: val, text: label });
          if (val === state.paymentOutcome) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const simPanel = el(
        "div",
        { id: "oak-sim-panel", className: "oak-sim-panel" },
        el(
          "div",
          { className: "oak-container" },
          el("h2", {
            className: "oak-h3",
            text: "Simulador pre-D1 de roles, estados y pasarela Stripe modo test",
          }),
          el(
            "div",
            { className: "oak-sim-grid" },
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "sim-role",
                text: "Rol activo en sesión",
              }),
              roleSelect,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "sim-state",
                text: "Estado de contenido (§11.4)",
              }),
              stateSelect,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "sim-capacity",
                text: "Simulación de cupo",
              }),
              capSelect,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "sim-payment",
                text: "Resultado pago Stripe test",
              }),
              paySelect,
            ),
          ),
          el(
            "div",
            { className: "oak-sim-actions" },
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/pro/invitacion",
              text: "Probar invitación /pro",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/soporte",
              text: "Abrir /soporte (ADMIN + MFA)",
            }),
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-tertiary",
              text: "Restablecer simulación",
              onClick: () => {
                state.contentState = "normal";
                state.capacityOverride = "auto";
                state.paymentOutcome = "CONFIRMED";
                state.recentAuthMinutes = 5;
                renderApp();
              },
            }),
          ),
        ),
      );
      govBar.append(simPanel);
    }

    return govBar;
  }

  function isNavActive(routePath, key) {
    switch (key) {
      case "home":
        return routePath === "/";
      case "explore":
        return routePath === "/explorar" || routePath.startsWith("/retos/");
      case "challenges":
        return routePath === "/mis-retos" || routePath === "/mis-retos/favoritos";
      case "trajectory":
        return routePath === "/trayectoria";
      default:
        return false;
    }
  }

  function renderHeader(routePath) {
    const account = getActiveAccount();
    const hasActiveOrg = account.membership && account.membership.status === "ACTIVE";
    const navItems = [
      { key: "home", label: "Inicio", href: "#/", icon: "home" },
      { key: "explore", label: "Explorar", href: "#/explorar", icon: "compass" },
      { key: "challenges", label: "Mis retos", href: "#/mis-retos", icon: "flag" },
      { key: "trajectory", label: "Trayectoria", href: "#/trayectoria", icon: "trending-up" },
    ];

    const navEl = el(
      "nav",
      {
        className: "oak-desktop-nav",
        attrs: new Map([["aria-label", "Navegación principal"]]),
      },
      ...navItems.map((item) => {
        const active = isNavActive(routePath, item.key);
        return el(
          "a",
          {
            className: "oak-nav-link",
            href: item.href,
            attrs: active ? new Map([["aria-current", "page"]]) : new Map(),
          },
          createIcon(item.icon, 20),
          el("span", { text: item.label }),
        );
      }),
    );

    const accountControls = el("div", { className: "oak-account-controls" });
    if (account.platformRole === "ANONYMOUS") {
      accountControls.append(
        el(
          "a",
          { className: "oak-header-btn oak-header-btn-outline", href: "#/entrar" },
          createIcon("user", 18),
          el("span", { text: "Entrar" }),
        ),
        el("a", {
          className: "oak-header-btn oak-btn-primary",
          href: "#/registro",
          text: "Crear cuenta",
        }),
      );
    } else {
      if (hasActiveOrg) {
        accountControls.append(
          el(
            "a",
            { className: "oak-header-btn oak-header-btn-pro", href: "#/pro" },
            createIcon("layout-dashboard", 18),
            el("span", { text: "Espacio organizador" }),
          ),
        );
      }
      accountControls.append(
        el(
          "a",
          {
            className: "oak-header-btn oak-header-btn-outline",
            href: "#/perfil",
            attrs: routePath === "/perfil" ? new Map([["aria-current", "page"]]) : new Map(),
          },
          createIcon("user", 18),
          el("span", { text: "Mi cuenta" }),
        ),
      );
    }

    return el(
      "header",
      { className: "oak-header" },
      el(
        "div",
        { className: "oak-container oak-header-inner" },
        el(
          "a",
          {
            className: "oak-brand-link",
            href: "#/",
            attrs: new Map([["aria-label", "OAK — Inicio"]]),
          },
          createBrandMark(),
          el("span", { text: "OAK" }),
        ),
        navEl,
        accountControls,
      ),
    );
  }

  function renderMobileBottomNav(routePath) {
    if (routePath.startsWith("/inscripciones/")) {
      return null;
    }
    const navItems = [
      { key: "home", label: "Inicio", href: "#/", icon: "home" },
      { key: "explore", label: "Explorar", href: "#/explorar", icon: "compass" },
      { key: "challenges", label: "Mis retos", href: "#/mis-retos", icon: "flag" },
      { key: "trajectory", label: "Trayectoria", href: "#/trayectoria", icon: "trending-up" },
    ];
    return el(
      "nav",
      {
        className: "oak-bottom-nav",
        attrs: new Map([["aria-label", "Navegación móvil principal"]]),
      },
      el(
        "ul",
        { className: "oak-bottom-nav-list" },
        ...navItems.map((item) => {
          const active = isNavActive(routePath, item.key);
          return el(
            "li",
            null,
            el(
              "a",
              {
                className: "oak-bottom-nav-link",
                href: item.href,
                attrs: active ? new Map([["aria-current", "page"]]) : new Map(),
              },
              createIcon(item.icon, 20),
              el("span", { text: item.label }),
            ),
          );
        }),
      ),
    );
  }

  function renderFooter() {
    return el(
      "footer",
      { className: "oak-footer" },
      el(
        "div",
        { className: "oak-container oak-footer-grid" },
        el(
          "div",
          { className: "oak-stack" },
          el("p", {
            className: "oak-hero-signature",
            text: "Overcome. Achieve. Keep going.",
          }),
          el("p", {
            text: "Prototipo interactivo pre-D1 · Trail y running en la Comunidad de Madrid · Idioma es-ES · Datos sintéticos oak-seed.v1 (@oak-demo.invalid).",
          }),
        ),
        el(
          "ul",
          { className: "oak-footer-links" },
          el("li", null, el("a", { className: "oak-footer-link", href: "#/", text: "Inicio" })),
          el(
            "li",
            null,
            el("a", { className: "oak-footer-link", href: "#/explorar", text: "Explorar retos" }),
          ),
          el(
            "li",
            null,
            el("a", { className: "oak-footer-link", href: "#/mis-retos", text: "Mis retos" }),
          ),
          el(
            "li",
            null,
            el("a", { className: "oak-footer-link", href: "#/trayectoria", text: "Trayectoria" }),
          ),
        ),
      ),
    );
  }

  function renderHomeView() {
    const override = renderContentStateOverride("el catálogo inicial");
    const openEvents = state.events.filter(isEventOpenForPublicDiscovery);

    const searchKeywordInput = el("input", {
      id: "home-q",
      className: "oak-input",
      type: "search",
      attrs: new Map([["maxlength", "80"]]),
    });
    const disciplineSelect = el(
      "select",
      { id: "home-disciplina", className: "oak-select" },
      el("option", { value: "", text: "Todas (trail y running)" }),
      el("option", { value: "trail", text: "Trail" }),
      el("option", { value: "running", text: "Running" }),
    );
    const municipalitySelect = el(
      "select",
      { id: "home-municipio", className: "oak-select" },
      el("option", { value: "", text: "Toda la Comunidad de Madrid" }),
      ...MADRID_MUNICIPALITIES.map((m) => el("option", { value: m, text: m })),
    );

    const hero = el(
      "section",
      { className: "oak-hero" },
      el("div", { className: "oak-hero-bg" }, createTopographicSvg("trail")),
      el(
        "div",
        { className: "oak-hero-content" },
        el(
          "div",
          { className: "oak-row-actions" },
          createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-06"),
          createStatusBadge("info", "map-pin", "Comunidad de Madrid · Trail y Running"),
        ),
        el("h1", {
          className: "oak-type-display oak-hero-title",
          text: "Your next challenge starts here.",
        }),
        el("p", { className: "oak-hero-signature", text: "Overcome. Achieve. Keep going." }),
        el("p", {
          className: "oak-hero-lead",
          text: "Descubre pruebas de trail y running en la Comunidad de Madrid, compara modalidades sin sorpresas y construye tu historia deportiva paso a paso.",
        }),
        el(
          "form",
          {
            className: "oak-search-box",
            role: "search",
            attrs: new Map([["aria-label", "Buscar retos deportivos en la Comunidad de Madrid"]]),
            onSubmit: (ev) => {
              ev.preventDefault();
              const params = new URLSearchParams();
              if (searchKeywordInput.value.trim()) {
                params.set("q", searchKeywordInput.value.trim().slice(0, 80));
              }
              if (disciplineSelect.value) {
                params.set("disciplina", disciplineSelect.value);
              }
              if (municipalitySelect.value) {
                params.set("municipio", municipalitySelect.value);
              }
              const qs = params.toString();
              navigateTo(qs ? `#/explorar?${qs}` : "#/explorar");
            },
          },
          el(
            "div",
            { className: "oak-search-grid" },
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "home-q",
                text: "Nombre del reto o zona",
              }),
              searchKeywordInput,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "home-disciplina",
                text: "Disciplina",
              }),
              disciplineSelect,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "home-municipio",
                text: "Ubicación en Madrid",
              }),
              municipalitySelect,
            ),
            el(
              "button",
              { type: "submit", className: "oak-btn oak-btn-primary" },
              createIcon("search", 18),
              el("span", { text: "Buscar retos" }),
            ),
          ),
        ),
      ),
    );

    if (override) {
      return el("div", { className: "oak-stack-lg" }, hero, override);
    }

    const cards =
      state.contentState === "empty"
        ? createAlert(
            "info",
            "No hay pruebas abiertas publicadas ahora mismo",
            "Explora más adelante o revisa los filtros del catálogo en Madrid.",
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/explorar",
              text: "Ir a Explorar",
            }),
          )
        : el(
            "div",
            { className: "oak-grid-cards" },
            ...openEvents.map((evt, idx) => createEventCard(evt, `home-${idx}`)),
          );

    return el(
      "div",
      { className: "oak-stack-lg" },
      hero,
      el(
        "section",
        { className: "oak-stack", attrs: new Map([["aria-labelledby", "home-selection-title"]]) },
        el(
          "div",
          { className: "oak-row-actions" },
          el("h2", {
            id: "home-selection-title",
            className: "oak-h2",
            text: "Selección en Madrid · Próximas pruebas abiertas",
          }),
          el("a", {
            className: "oak-btn oak-btn-secondary",
            href: "#/explorar",
            text: "Ver todo el catálogo",
          }),
        ),
        el("p", {
          className: "oak-text-canvas-sub",
          text: "Selección cronológica determinista de eventos publicados y abiertos (sin algoritmos opacos ni IA).",
        }),
        cards,
      ),
    );
  }

  function filterEvents(query) {
    const q = normalizeText(query.get("q") || "");
    const disc = query.get("disciplina") || "";
    const muni = normalizeText(query.get("municipio") || "");
    const level = query.get("nivel") || "";
    const dist = query.get("distancia") || "";
    const minElev = Number(query.get("desnivelMin") || 0);
    const fechaDesde = query.get("fechaDesde") || "";
    const fechaHasta = query.get("fechaHasta") || "";
    const orden = query.get("orden") || "fecha_asc";

    if (state.contentState === "empty" || state.contentState === "filtered-empty") {
      return { events: [], dateRangeError: "" };
    }
    if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
      return {
        events: [],
        dateRangeError: "La fecha de inicio no puede ser posterior a la fecha de fin.",
      };
    }

    const filtered = state.events.filter((evt) => {
      if (!isEventOpenForPublicDiscovery(evt)) {
        return false;
      }
      if (disc && evt.discipline !== disc) {
        return false;
      }
      if (muni && normalizeText(evt.municipality) !== muni) {
        return false;
      }
      if (q) {
        const hay = normalizeText(`${evt.title} ${evt.municipality} ${evt.locationName}`);
        if (!hay.includes(q)) {
          return false;
        }
      }
      if (fechaDesde && evt.startsAtUtc.slice(0, 10) < fechaDesde) {
        return false;
      }
      if (fechaHasta && evt.startsAtUtc.slice(0, 10) > fechaHasta) {
        return false;
      }
      const hasMatchingMod = evt.modalities.some((mod) => {
        if (level && mod.level !== level) {
          return false;
        }
        if (dist === "hasta-10k" && mod.distanceMeters > 10000) {
          return false;
        }
        if (dist === "10k-25k" && (mod.distanceMeters < 10000 || mod.distanceMeters > 25000)) {
          return false;
        }
        if (dist === "mas-25k" && mod.distanceMeters <= 25000) {
          return false;
        }
        if (minElev > 0 && mod.elevationGainMeters < minElev) {
          return false;
        }
        return true;
      });
      return hasMatchingMod;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (orden === "precio_asc") {
        const pA = Math.min(...a.modalities.map((m) => getActivePriceTier(m).totalCents));
        const pB = Math.min(...b.modalities.map((m) => getActivePriceTier(m).totalCents));
        return pA - pB;
      }
      if (orden === "distancia_asc") {
        const dA = Math.min(...a.modalities.map((m) => m.distanceMeters));
        const dB = Math.min(...b.modalities.map((m) => m.distanceMeters));
        return dA - dB;
      }
      return Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc);
    });

    return { events: sorted, dateRangeError: "" };
  }

  function buildExploreFilterForm(query, idPrefix, onApplyDone) {
    const qInput = el("input", {
      id: `${idPrefix}-q`,
      className: "oak-input",
      type: "search",
      value: query.get("q") || "",
      attrs: new Map([["maxlength", "80"]]),
    });

    const discSelect = el(
      "select",
      { id: `${idPrefix}-disc`, className: "oak-select" },
      el("option", { value: "", text: "Todas (trail y running)" }),
      el("option", { value: "trail", text: "Trail" }),
      el("option", { value: "running", text: "Running" }),
    );
    discSelect.value = query.get("disciplina") || "";

    const muniSelect = el(
      "select",
      { id: `${idPrefix}-muni`, className: "oak-select" },
      el("option", { value: "", text: "Todos los municipios de Madrid" }),
      ...MADRID_MUNICIPALITIES.map((m) => el("option", { value: m, text: m })),
    );
    muniSelect.value = query.get("municipio") || "";

    const distSelect = el(
      "select",
      { id: `${idPrefix}-dist`, className: "oak-select" },
      el("option", { value: "", text: "Todas las distancias" }),
      el("option", { value: "hasta-10k", text: "Hasta 10 km" }),
      el("option", { value: "10k-25k", text: "De 10 km a 25 km" }),
      el("option", { value: "mas-25k", text: "Más de 25 km" }),
    );
    distSelect.value = query.get("distancia") || "";

    const levelSelect = el(
      "select",
      { id: `${idPrefix}-level`, className: "oak-select" },
      el("option", { value: "", text: "Todos los niveles" }),
      el("option", { value: "INICIACION", text: "Iniciación" }),
      el("option", { value: "MEDIO", text: "Medio" }),
      el("option", { value: "AVANZADO", text: "Avanzado" }),
    );
    levelSelect.value = query.get("nivel") || "";

    const elevInput = el("input", {
      id: `${idPrefix}-elev`,
      className: "oak-input",
      type: "number",
      value: query.get("desnivelMin") || "",
      attrs: new Map([
        ["min", "0"],
        ["step", "100"],
      ]),
    });

    const fromInput = el("input", {
      id: `${idPrefix}-from`,
      className: "oak-input",
      type: "date",
      value: query.get("fechaDesde") || "",
      attrs: new Map([["aria-describedby", `${idPrefix}-date-hint`]]),
    });

    const toInput = el("input", {
      id: `${idPrefix}-to`,
      className: "oak-input",
      type: "date",
      value: query.get("fechaHasta") || "",
      attrs: new Map([["aria-describedby", `${idPrefix}-date-hint`]]),
    });

    const sortSelect = el(
      "select",
      { id: `${idPrefix}-sort`, className: "oak-select" },
      el("option", { value: "fecha_asc", text: "Fecha más próxima" }),
      el("option", { value: "precio_asc", text: "Precio más bajo" }),
      el("option", { value: "distancia_asc", text: "Menor distancia" }),
    );
    sortSelect.value = query.get("orden") || "fecha_asc";

    const form = el(
      "form",
      {
        className: "oak-stack",
        onSubmit: (ev) => {
          ev.preventDefault();
          const next = new URLSearchParams();
          if (qInput.value.trim()) {
            next.set("q", qInput.value.trim().slice(0, 80));
          }
          if (discSelect.value) {
            next.set("disciplina", discSelect.value);
          }
          if (muniSelect.value) {
            next.set("municipio", muniSelect.value);
          }
          if (distSelect.value) {
            next.set("distancia", distSelect.value);
          }
          if (levelSelect.value) {
            next.set("nivel", levelSelect.value);
          }
          if (elevInput.value && Number(elevInput.value) > 0) {
            next.set("desnivelMin", String(Number(elevInput.value)));
          }
          if (fromInput.value) {
            next.set("fechaDesde", fromInput.value);
          }
          if (toInput.value) {
            next.set("fechaHasta", toInput.value);
          }
          if (sortSelect.value && sortSelect.value !== "fecha_asc") {
            next.set("orden", sortSelect.value);
          }
          if (state.contentState === "filtered-empty" || state.contentState === "empty") {
            state.contentState = "normal";
          }
          if (typeof onApplyDone === "function") {
            onApplyDone();
          }
          const qs = next.toString();
          navigateTo(qs ? `#/explorar?${qs}` : "#/explorar");
          announcePolite("Filtros aplicados al catálogo.");
        },
      },
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-q`, text: "Palabra clave" }),
        qInput,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-disc`, text: "Disciplina" }),
        discSelect,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: `${idPrefix}-muni`,
          text: "Municipio en Madrid",
        }),
        muniSelect,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-dist`, text: "Distancia" }),
        distSelect,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-level`, text: "Nivel" }),
        levelSelect,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: `${idPrefix}-elev`,
          text: "Desnivel positivo mínimo (+m, trail)",
        }),
        elevInput,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-from`, text: "Fecha desde" }),
        fromInput,
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", { className: "oak-label", htmlFor: `${idPrefix}-to`, text: "Fecha hasta" }),
        toInput,
        el("span", {
          id: `${idPrefix}-date-hint`,
          className: "oak-hint",
          text: "Formato YYYY-MM-DD; la fecha de inicio debe ser menor o igual a la de fin.",
        }),
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: `${idPrefix}-sort`,
          text: "Ordenación determinista",
        }),
        sortSelect,
      ),
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "submit",
          className: "oak-btn oak-btn-primary",
          text: "Aplicar filtros",
        }),
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-tertiary",
          text: "Limpiar filtros",
          onClick: () => {
            state.contentState = "normal";
            if (typeof onApplyDone === "function") {
              onApplyDone();
            }
            navigateTo("#/explorar");
          },
        }),
      ),
    );
    return form;
  }

  function renderExploreView(query) {
    const override = renderContentStateOverride("el catálogo de exploración");
    const breadcrumbs = createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Explorar" }]);

    const filterMeta = [
      ["q", "Búsqueda"],
      ["disciplina", "Disciplina"],
      ["municipio", "Municipio"],
      ["distancia", "Distancia"],
      ["nivel", "Nivel"],
      ["desnivelMin", "Desnivel mínimo"],
      ["fechaDesde", "Desde"],
      ["fechaHasta", "Hasta"],
    ];

    const activeChips = [];
    for (const [paramKey, label] of filterMeta) {
      const val = query.get(paramKey);
      if (val) {
        activeChips.push({ paramKey, label, val });
      }
    }

    const { events, dateRangeError } = filterEvents(query);

    const chipsRow =
      activeChips.length > 0
        ? el(
            "div",
            {
              className: "oak-chips-row",
              role: "region",
              attrs: new Map([["aria-label", "Filtros activos"]]),
            },
            ...activeChips.map((chip) =>
              el(
                "button",
                {
                  type: "button",
                  className: "oak-chip",
                  attrs: new Map([
                    ["aria-pressed", "true"],
                    ["aria-label", `Quitar filtro ${chip.label}: ${chip.val}`],
                  ]),
                  onClick: () => {
                    const next = new URLSearchParams(query.toString());
                    next.delete(chip.paramKey);
                    const qs = next.toString();
                    navigateTo(qs ? `#/explorar?${qs}` : "#/explorar");
                    announcePolite(`Filtro ${chip.label} eliminado.`);
                  },
                },
                el("span", { text: `${chip.label}: ${chip.val}` }),
                createIcon("close", 16),
              ),
            ),
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-tertiary",
              text: "Limpiar filtros",
              onClick: () => {
                state.contentState = "normal";
                navigateTo("#/explorar");
              },
            }),
          )
        : null;

    const filterTrigger = el(
      "button",
      {
        type: "button",
        className: "oak-btn oak-btn-secondary oak-mobile-filter-trigger",
        attrs: new Map([["data-focus-id", "mobile-filters-open"]]),
        onClick: () => {
          state.activeModal = { type: "explore-filters", queryString: query.toString() };
          state.activeFocusReturnSelector = '[data-focus-id="mobile-filters-open"]';
          renderApp();
        },
      },
      createIcon("sliders", 18),
      el("span", {
        text:
          activeChips.length > 0
            ? `Abrir filtros (${activeChips.length} activos)`
            : "Abrir filtros",
      }),
    );

    const desktopSidebar = el(
      "aside",
      {
        className: "oak-card oak-desktop-filters",
        attrs: new Map([["aria-label", "Panel de filtros del catálogo"]]),
      },
      el("h2", { className: "oak-h3", text: "Filtrar pruebas en Madrid" }),
      buildExploreFilterForm(query, "desk"),
    );

    let resultsSection;
    if (override) {
      resultsSection = override;
    } else if (dateRangeError) {
      resultsSection = createAlert("danger", "Rango de fechas inválido", dateRangeError);
    } else if (events.length === 0) {
      resultsSection = createAlert(
        "warning",
        "No hay pruebas abiertas que coincidan con tus filtros actuales",
        "Prueba a retirar alguno de los criterios activos o limpia todos los filtros para ver el catálogo disponible en la Comunidad de Madrid.",
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-primary",
          text: "Limpiar filtros",
          onClick: () => {
            state.contentState = "normal";
            navigateTo("#/explorar");
          },
        }),
      );
    } else {
      resultsSection = el(
        "div",
        { className: "oak-grid-cards" },
        ...events.map((evt, idx) => createEventCard(evt, `exp-${idx}`)),
      );
    }

    return el(
      "div",
      { className: "oak-stack" },
      breadcrumbs,
      el("h1", { className: "oak-h1", text: "Explorar retos en la Comunidad de Madrid" }),
      el("p", {
        className: "oak-text-canvas-sub",
        text: "Catálogo determinista filtrado por disciplina, municipio, fecha, distancia, nivel y desnivel. Sin mapa ni recomendaciones algorítmicas opacas.",
      }),
      el(
        "div",
        { className: "oak-mobile-filter-bar" },
        filterTrigger,
        el("p", {
          className: "oak-text-canvas-sub",
          attrs: new Map([["aria-live", "polite"]]),
          text: `Mostrando ${events.length} reto(s) abierto(s) en Madrid`,
        }),
      ),
      chipsRow,
      el(
        "div",
        { className: "oak-explore-layout" },
        desktopSidebar,
        el(
          "section",
          { attrs: new Map([["aria-label", "Resultados del catálogo"]]) },
          resultsSection,
        ),
      ),
    );
  }

  function renderEventDetailView(slug) {
    const override = renderContentStateOverride("la ficha del reto");
    if (override) {
      return override;
    }

    const event = state.events.find((e) => e.slug === slug);
    const account = getActiveAccount();
    const isOwnerOrgMember =
      event &&
      account.membership &&
      account.membership.status === "ACTIVE" &&
      account.membership.organizationId === event.organizationId;

    if (!event || (event.status === "DRAFT" && !isOwnerOrgMember)) {
      return renderNotFoundView();
    }

    const org = getOrganizationById(event.organizationId);
    const effectiveStatus = getEffectiveEventStatus(event);
    const badgeInfo = getEventBadgeInfo(event);
    const totalSpotsRemaining = event.modalities.reduce(
      (sum, m) => sum + getEffectiveRemainingSpots(event, m),
      0,
    );
    const canRegister =
      effectiveStatus === "PUBLISHED" &&
      Date.parse(event.registrationClosesAtUtc) > REFERENCE_NOW_MS &&
      totalSpotsRemaining > 0;

    const existingDraft = account.id
      ? state.registrations.find(
          (r) => r.userId === account.id && r.eventId === event.id && r.status === "DRAFT",
        )
      : null;

    let ctaNode;
    if (canRegister) {
      ctaNode = el("a", {
        className: "oak-btn oak-btn-primary",
        href:
          account.platformRole === "ANONYMOUS"
            ? `#/entrar?returnTo=${encodeURIComponent(`/inscripciones/${event.id}/modalidad`)}`
            : `#/inscripciones/${event.id}/modalidad`,
        text: existingDraft ? "Continuar inscripción" : "Inscribirme en este reto",
      });
    } else {
      let blockLabel = "Inscripciones no disponibles";
      if (effectiveStatus === "CLOSED") {
        blockLabel = "Inscripciones cerradas";
      } else if (effectiveStatus === "CANCELLED") {
        blockLabel = "Prueba cancelada";
      } else if (effectiveStatus === "COMPLETED") {
        blockLabel = "Prueba finalizada";
      } else if (totalSpotsRemaining === 0) {
        blockLabel = "Plazas agotadas";
      }
      ctaNode = el(
        "div",
        { className: "oak-stack" },
        el(
          "button",
          {
            type: "button",
            className: "oak-btn",
            disabled: true,
            attrs: new Map([["aria-describedby", "event-blocked-reason"]]),
          },
          createIcon("lock", 18),
          el("span", { text: blockLabel }),
        ),
        el("p", {
          id: "event-blocked-reason",
          className: "oak-text-secondary-raised",
          text: `${blockLabel}. No hay lista de espera simulada en V1; consulta otras pruebas abiertas.`,
        }),
        el("a", {
          className: "oak-btn oak-btn-secondary",
          href: "#/explorar",
          text: "Explorar otras pruebas abiertas",
        }),
      );
    }

    const desktopModTable = el(
      "div",
      { className: "oak-desktop-table-wrap" },
      el(
        "table",
        { className: "oak-table" },
        el("caption", { text: `Comparativa de modalidades — ${event.title}` }),
        el(
          "thead",
          null,
          el(
            "tr",
            null,
            el("th", { attrs: new Map([["scope", "col"]]), text: "Modalidad" }),
            el("th", { attrs: new Map([["scope", "col"]]), text: "Distancia y desnivel" }),
            el("th", { attrs: new Map([["scope", "col"]]), text: "Nivel y límite" }),
            el("th", { attrs: new Map([["scope", "col"]]), text: "Cupo disponible" }),
            el("th", { attrs: new Map([["scope", "col"]]), text: "Tarifa vigente (EUR)" }),
            el("th", { attrs: new Map([["scope", "col"]]), text: "Selección" }),
          ),
        ),
        el(
          "tbody",
          null,
          ...event.modalities.map((mod) => {
            const tier = getActivePriceTier(mod);
            const spots = getEffectiveRemainingSpots(event, mod);
            const modAvail = canRegister && spots > 0;
            const spotText =
              spots === 0 ? "Agotada (0)" : spots === 1 ? "Última plaza (1)" : `${spots} plazas`;
            return el(
              "tr",
              null,
              el("th", { attrs: new Map([["scope", "row"]]), text: mod.name }),
              el("td", {
                text: `${formatDistanceKm(mod.distanceMeters)} · +${mod.elevationGainMeters} m`,
              }),
              el("td", { text: `${mod.level} · ${mod.timeLimitMinutes} min` }),
              el("td", { text: spotText }),
              el("td", {
                text:
                  tier.totalCents === 0
                    ? "0,00 EUR (Gratuita)"
                    : `${formatEurCents(tier.amountCents)} + ${formatEurCents(tier.managementFeeCents)} gestión = ${formatEurCents(tier.totalCents)}`,
              }),
              el(
                "td",
                null,
                modAvail
                  ? el("a", {
                      className: "oak-btn oak-btn-secondary",
                      href:
                        account.platformRole === "ANONYMOUS"
                          ? `#/entrar?returnTo=${encodeURIComponent(`/inscripciones/${event.id}/modalidad?modalidadId=${mod.id}`)}`
                          : `#/inscripciones/${event.id}/modalidad?modalidadId=${mod.id}`,
                      text: `Elegir ${mod.name}`,
                    })
                  : el(
                      "button",
                      { type: "button", className: "oak-btn", disabled: true },
                      createIcon("lock", 16),
                      el("span", { text: spots === 0 ? "Agotada" : "No disponible" }),
                    ),
              ),
            );
          }),
        ),
      ),
    );

    const mobileModCards = el(
      "div",
      { className: "oak-mobile-table-cards" },
      ...event.modalities.map((mod) => {
        const tier = getActivePriceTier(mod);
        const spots = getEffectiveRemainingSpots(event, mod);
        const modAvail = canRegister && spots > 0;
        const spotText =
          spots === 0 ? "Agotada (0)" : spots === 1 ? "Última plaza (1)" : `${spots} plazas`;
        return el(
          "article",
          { className: "oak-card oak-stack" },
          el("h3", { className: "oak-h3", text: mod.name }),
          el(
            "dl",
            { className: "oak-dl" },
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Distancia y desnivel" }),
              el("dd", {
                text: `${formatDistanceKm(mod.distanceMeters)} · +${mod.elevationGainMeters} m`,
              }),
            ),
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Nivel y límite" }),
              el("dd", { text: `${mod.level} · ${mod.timeLimitMinutes} min` }),
            ),
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Cupo disponible" }),
              el("dd", { text: spotText }),
            ),
            el(
              "div",
              { className: "oak-dl-row oak-dl-total" },
              el("dt", { text: `Total (${tier.label})` }),
              el("dd", {
                text:
                  tier.totalCents === 0 ? "0,00 EUR (Gratuita)" : formatEurCents(tier.totalCents),
              }),
            ),
          ),
          modAvail
            ? el("a", {
                className: "oak-btn oak-btn-secondary",
                href:
                  account.platformRole === "ANONYMOUS"
                    ? `#/entrar?returnTo=${encodeURIComponent(`/inscripciones/${event.id}/modalidad?modalidadId=${mod.id}`)}`
                    : `#/inscripciones/${event.id}/modalidad?modalidadId=${mod.id}`,
                text: `Elegir ${mod.name}`,
              })
            : el(
                "button",
                { type: "button", className: "oak-btn", disabled: true },
                createIcon("lock", 16),
                el("span", { text: spots === 0 ? "Agotada" : "No disponible" }),
              ),
        );
      }),
    );

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([
        { label: "Inicio", href: "#/" },
        { label: "Explorar", href: "#/explorar" },
        { label: event.title },
      ]),
      el(
        "section",
        { className: "oak-card oak-stack" },
        el(
          "div",
          { className: "oak-card-media" },
          createTopographicSvg(event.discipline),
          el("span", {
            className: "oak-card-media-label",
            text: `${event.discipline === "trail" ? "Trail" : "Running"} · ${event.municipality} (Fallback topográfico D1-12)`,
          }),
        ),
        el(
          "div",
          { className: "oak-row-actions" },
          createStatusBadge(badgeInfo.tone, badgeInfo.icon, badgeInfo.text),
          createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-08 / D1-10"),
        ),
        el("h1", { className: "oak-h1", text: event.title }),
        el(
          "dl",
          { className: "oak-dl" },
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Fecha y hora de salida" }),
            el("dd", { text: formatDateTimeMadrid(event.startsAtUtc) }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Cierre de inscripciones" }),
            el("dd", { text: formatDateTimeMadrid(event.registrationClosesAtUtc) }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Ubicación en Comunidad de Madrid" }),
            el("dd", { text: `${event.locationName} (${event.municipality})` }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Precio total desde" }),
            el("dd", { text: `${getMinPriceText(event)} — gastos de gestión incluidos` }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Organizador y contacto institucional" }),
            el("dd", {
              text: `${org ? org.displayName : "Organización OAK"} · ${event.publicContactEmail}`,
            }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Plazas totales disponibles" }),
            el("dd", { text: `${totalSpotsRemaining} plaza(s)` }),
          ),
        ),
        el("hr", { className: "oak-divider" }),
        el("h2", { className: "oak-h3", text: "Qué incluye y reglamento" }),
        el("p", { text: event.includesSummary }),
        el("p", { text: event.regulationSummary }),
        el("h2", { className: "oak-h3", text: "Seguridad y política de cancelación (D1-08)" }),
        el("p", { text: event.safetySummary }),
        el("p", { text: event.cancellationPolicySummary }),
        el(
          "div",
          { className: "oak-row-actions" },
          ctaNode,
          createFavouriteButton(event, `fav-detail-${event.id}`),
        ),
      ),
      el(
        "section",
        { className: "oak-stack", attrs: new Map([["aria-labelledby", "modalities-title"]]) },
        el("h2", {
          id: "modalities-title",
          className: "oak-h2",
          text: "Comparativa de modalidades",
        }),
        desktopModTable,
        mobileModCards,
      ),
    );
  }

  function renderAuthView(mode, query) {
    const returnRaw = query.get("returnTo") || "";
    const validatedReturn = validateReturnTo(returnRaw);
    const motivo = query.get("motivo") || "";
    const emailInput = el("input", {
      id: "auth-email",
      className: "oak-input",
      type: "email",
      required: true,
      attrs: new Map([["aria-describedby", "auth-email-hint"]]),
    });
    const passInput = el("input", {
      id: "auth-pass",
      className: "oak-input",
      type: "password",
      required: true,
      attrs: new Map([["aria-describedby", "auth-pass-hint"]]),
    });
    const nameInput = el("input", {
      id: "auth-name",
      className: "oak-input",
      type: "text",
      required: mode === "register",
    });
    const consentInput = el("input", {
      id: "auth-consent",
      className: "oak-check-input",
      type: "checkbox",
      required: mode === "register",
    });

    const summaryMount = el("div");
    let showPass = false;

    function completeLoginWithAccount(accountKey) {
      state.roleKey = accountKey;
      state.recentAuthMinutes = 1;
      const dest = validatedReturn || "/mis-retos";
      const qIdx = dest.indexOf("?");
      if (qIdx >= 0) {
        const destParams = new URLSearchParams(dest.slice(qIdx + 1));
        if (destParams.get("intent") === "fav" && destParams.get("eventId")) {
          const evtId = destParams.get("eventId");
          if (!isFavourite(evtId)) {
            toggleFavouriteForCurrentUser(evtId);
          }
          destParams.delete("intent");
          destParams.delete("eventId");
          const cleanQs = destParams.toString();
          const cleanPath = dest.slice(0, qIdx);
          navigateTo(cleanQs ? `#${cleanPath}?${cleanQs}` : `#${cleanPath}`);
          return;
        }
      }
      navigateTo(`#${dest}`);
    }

    const titleMap = new Map([
      ["login", "Entrar en OAK"],
      ["register", "Crea tu cuenta en OAK"],
      ["recover", "Recuperar acceso"],
    ]);

    const form = el("form", {
      className: "oak-stack",
      attrs: new Map([["novalidate", "true"]]),
      onSubmit: (ev) => {
        ev.preventDefault();
        summaryMount.replaceChildren();
        const errors = [];
        if (mode === "register" && !nameInput.value.trim()) {
          errors.push({ fieldId: "auth-name", message: "Indica tu nombre completo." });
        }
        if (!emailInput.value.trim() || !emailInput.value.includes("@")) {
          errors.push({
            fieldId: "auth-email",
            message: "Introduce un correo electrónico sintético válido (@oak-demo.invalid).",
          });
        }
        if (mode !== "recover" && passInput.value.trim().length < 6) {
          errors.push({
            fieldId: "auth-pass",
            message: "La contraseña debe tener al menos 6 caracteres en este prototipo.",
          });
        }
        if (mode === "register" && !consentInput.checked) {
          errors.push({
            fieldId: "auth-consent",
            message: "Debes aceptar la política de privacidad vigente.",
          });
        }

        if (errors.length > 0) {
          const summary = createFormErrorSummary(errors, "auth-error-summary");
          if (summary) {
            summaryMount.append(summary);
            summary.focus();
          }
          return;
        }

        if (mode === "recover") {
          summaryMount.append(
            createAlert(
              "success",
              "Solicitud registrada sin enumeración de cuentas",
              "Si el correo está registrado, recibirás instrucciones en unos minutos en tu bandeja de pruebas.",
            ),
          );
          announcePolite("Solicitud de recuperación procesada.");
          return;
        }

        if (mode === "register") {
          completeLoginWithAccount("ATHLETE_NEW");
          return;
        }

        const matched = INITIAL_SEED.accounts.find(
          (a) => a.email && a.email.toLowerCase() === emailInput.value.trim().toLowerCase(),
        );
        completeLoginWithAccount(matched ? matched.key : "ATHLETE_HISTORY");
      },
    });

    if (mode === "register") {
      form.append(
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "auth-name",
            text: "Nombre y apellidos (obligatorio)",
          }),
          nameInput,
        ),
      );
    }

    form.append(
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: "auth-email",
          text: "Correo electrónico (obligatorio)",
        }),
        emailInput,
        el("span", {
          id: "auth-email-hint",
          className: "oak-hint",
          text: "Solo dominios reservados .invalid (p. ej. atleta.historial@oak-demo.invalid).",
        }),
      ),
    );

    if (mode !== "recover") {
      const togglePassBtn = el(
        "button",
        {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          attrs: new Map([["aria-pressed", "false"]]),
          onClick: () => {
            showPass = !showPass;
            passInput.setAttribute("type", showPass ? "text" : "password");
            togglePassBtn.setAttribute("aria-pressed", showPass ? "true" : "false");
            const span = togglePassBtn.querySelector("span");
            if (span) {
              span.textContent = showPass ? "Ocultar contraseña" : "Mostrar contraseña";
            }
          },
        },
        createIcon("eye", 18),
        el("span", { text: "Mostrar contraseña" }),
      );

      form.append(
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "auth-pass",
            text: "Contraseña (obligatorio)",
          }),
          el("span", {
            id: "auth-pass-hint",
            className: "oak-hint",
            text: "Mínimo 6 caracteres en simulación (nunca reutilices contraseñas reales).",
          }),
          passInput,
          el("div", { className: "oak-row-actions" }, togglePassBtn),
        ),
      );
    }

    if (mode === "register") {
      form.append(
        createAlert(
          "info",
          "Privacidad desde el diseño (blocked_by_D1_09)",
          "No solicitamos DNI, NIE, pasaporte ni datos médicos o clínicos para crear tu cuenta.",
        ),
        el(
          "label",
          { className: "oak-check-row", htmlFor: "auth-consent" },
          consentInput,
          el("span", {
            text: "Acepto la política de privacidad de OAK v1.0-synthetic (obligatorio).",
          }),
        ),
      );
    }

    const submitLabel =
      mode === "register"
        ? "Crear cuenta de deportista"
        : mode === "recover"
          ? "Enviar instrucciones de recuperación"
          : "Entrar en mi cuenta";

    form.append(
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", { type: "submit", className: "oak-btn oak-btn-primary", text: submitLabel }),
        mode === "login"
          ? el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/recuperar-acceso",
              text: "He olvidado mi contraseña",
            })
          : el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/entrar",
              text: "Ya tengo cuenta: Entrar",
            }),
      ),
    );

    const quickDemo =
      mode === "login"
        ? el(
            "div",
            { className: "oak-card oak-stack" },
            el("h2", {
              className: "oak-h3",
              text: "Acceso rápido con cuentas sintéticas (oak-seed.v1)",
            }),
            el(
              "div",
              { className: "oak-row-actions" },
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Entrar como Sofía Molina (con historial)",
                onClick: () => completeLoginWithAccount("ATHLETE_HISTORY"),
              }),
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Entrar como Lucas Herrero (cuenta nueva)",
                onClick: () => completeLoginWithAccount("ATHLETE_NEW"),
              }),
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Entrar como Carmen Ortega (ORG_OWNER)",
                onClick: () => completeLoginWithAccount("ORG_OWNER"),
              }),
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Entrar como Irene Pardo (ORG_VIEWER)",
                onClick: () => completeLoginWithAccount("ORG_VIEWER"),
              }),
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Entrar como Admin + MFA (/soporte)",
                onClick: () => completeLoginWithAccount("ADMIN_MFA"),
              }),
            ),
          )
        : null;

    let contextBanner = null;
    if (returnRaw && !validatedReturn) {
      contextBanner = createAlert(
        "warning",
        "Parámetro returnTo externo bloqueado (anti-open redirect)",
        "Se descartó el destino externo por seguridad fail-closed. Al iniciar sesión irás a /mis-retos.",
      );
    } else if (validatedReturn && validatedReturn.includes("intent=fav")) {
      contextBanner = createAlert(
        "info",
        "Inicia sesión para guardar este reto en favoritos",
        "Al autenticarte volverás automáticamente a tu contexto anterior conservando tus filtros.",
      );
    } else if (motivo === "reautenticacion") {
      contextBanner = createAlert(
        "warning",
        "Reautenticación reciente requerida (auth_time <= 15 min)",
        "Confirma tu sesión para completar operaciones sensibles de exportación o borrado RGPD.",
      );
    }

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([
        { label: "Inicio", href: "#/" },
        { label: titleMap.get(mode) || "Acceso" },
      ]),
      el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", { className: "oak-h1", text: titleMap.get(mode) || "Acceso" }),
        contextBanner,
        summaryMount,
        form,
      ),
      quickDemo,
    );
  }

  function renderProfileView() {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView("login", new URLSearchParams("returnTo=/perfil"));
    }
    const override = renderContentStateOverride("tu perfil");
    if (override) {
      return override;
    }

    const profile = account.athleteProfile || {
      fullName: account.displayName,
      phone: "",
      birthDate: "",
      municipality: "Madrid",
      emergencyContact: "",
      clubOrTeam: "",
      preferredDisciplines: ["running"],
      preferredLevel: "INICIACION",
    };

    const nameField = el("input", {
      id: "prof-name",
      className: "oak-input",
      type: "text",
      value: profile.fullName,
      required: true,
    });
    const phoneField = el("input", {
      id: "prof-phone",
      className: "oak-input",
      type: "tel",
      value: profile.phone || "",
    });
    const muniField = el(
      "select",
      { id: "prof-muni", className: "oak-select" },
      ...MADRID_MUNICIPALITIES.map((m) => {
        const opt = el("option", { value: m, text: m });
        if (m === profile.municipality) {
          opt.selected = true;
        }
        return opt;
      }),
    );
    const emergField = el("input", {
      id: "prof-emerg",
      className: "oak-input",
      type: "text",
      value: profile.emergencyContact || "",
    });
    const clubField = el("input", {
      id: "prof-club",
      className: "oak-input",
      type: "text",
      value: profile.clubOrTeam || "",
    });
    const commOptCheck = el("input", {
      id: "prof-comms-opt",
      className: "oak-check-input",
      type: "checkbox",
      checked: state.consents.some(
        (c) => c.userId === account.id && c.purpose === "EVENT_COMMUNICATIONS" && c.granted,
      ),
    });

    const msgArea = el("div");

    const profileForm = el(
      "form",
      {
        className: "oak-stack",
        onSubmit: (ev) => {
          ev.preventDefault();
          msgArea.replaceChildren();
          if (!nameField.value.trim()) {
            const sum = createFormErrorSummary(
              [{ fieldId: "prof-name", message: "El nombre completo es obligatorio." }],
              "prof-error-sum",
            );
            if (sum) {
              msgArea.append(sum);
              sum.focus();
            }
            return;
          }
          if (account.athleteProfile) {
            account.athleteProfile.fullName = nameField.value.trim();
            account.athleteProfile.phone = phoneField.value.trim();
            account.athleteProfile.municipality = muniField.value;
            account.athleteProfile.emergencyContact = emergField.value.trim();
            account.athleteProfile.clubOrTeam = clubField.value.trim();
          }
          msgArea.append(
            createAlert(
              "success",
              "Tus datos de perfil se han guardado",
              "Cambios conservados para reutilizar en futuras inscripciones.",
            ),
          );
          announcePolite("Tus datos de perfil se han guardado.");
        },
      },
      el(
        "div",
        { className: "oak-grid-2" },
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-name",
            text: "Nombre completo (obligatorio)",
          }),
          nameField,
        ),
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-email",
            text: "Correo de cuenta (solo lectura)",
          }),
          el("input", {
            id: "prof-email",
            className: "oak-input",
            type: "email",
            value: account.email || "",
            readOnly: true,
          }),
        ),
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-phone",
            text: "Teléfono (opcional)",
          }),
          phoneField,
        ),
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-muni",
            text: "Municipio habitual (Madrid)",
          }),
          muniField,
        ),
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-emerg",
            text: "Contacto de emergencia (opcional)",
          }),
          emergField,
        ),
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "prof-club",
            text: "Club o equipo (opcional)",
          }),
          clubField,
        ),
      ),
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "submit",
          className: "oak-btn oak-btn-primary",
          text: "Guardar cambios de perfil",
        }),
        account.membership && account.membership.status === "ACTIVE"
          ? el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/pro",
              text: "Cambiar a Espacio organizador (/pro)",
            })
          : null,
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-tertiary",
          text: "Cerrar sesión",
          onClick: () => {
            state.roleKey = "ANONYMOUS";
            navigateTo("#/");
          },
        }),
      ),
    );

    const userConsents = state.consents.filter((c) => c.userId === account.id);
    const rgpdCard = el(
      "section",
      { className: "oak-card oak-stack" },
      el("h2", { className: "oak-h2", text: "Privacidad, consentimientos y derechos RGPD" }),
      createStatusBadge("warning", "lock", "blocked_by_D1_09 · Cero DNI/NIE ni datos clínicos"),
      el("p", {
        text: "En V1 permanece bloqueada la recogida de DNI/NIE/pasaporte (documentNumber = null) y cualquier dato médico o biométrico (PENDING_D1_APPROVAL D1-09).",
      }),
      el(
        "label",
        { className: "oak-check-row", htmlFor: "prof-comms-opt" },
        commOptCheck,
        el("span", {
          text: "Autorizar comunicaciones operativas opcionales de eventos (registro append-only ConsentRecord)",
        }),
      ),
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          text: "Guardar preferencia de consentimiento",
          onClick: () => {
            state.consents.push({
              id: `c-${state.consents.length + 1}`,
              userId: account.id,
              purpose: "EVENT_COMMUNICATIONS",
              version: "v1.0-synthetic",
              granted: commOptCheck.checked,
              actedAtUtc: REFERENCE_NOW_ISO,
              context: "perfil_usuario",
            });
            announcePolite("Nuevo registro append-only guardado en ConsentRecord.");
            renderApp();
          },
        }),
      ),
      el("h3", { className: "oak-h3", text: "Historial append-only de consentimientos" }),
      el(
        "ul",
        { className: "oak-card-meta-list" },
        ...userConsents.map((c) =>
          el("li", {
            text: `${c.purpose} · Estado: ${c.granted ? "Otorgado" : "Revocado"} · ${c.version} · ${formatDateTimeMadrid(c.actedAtUtc)}`,
          }),
        ),
      ),
      el("hr", { className: "oak-divider" }),
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          attrs: new Map([["data-focus-id", "rgpd-export-btn"]]),
          onClick: () => {
            state.activeModal = { type: "rgpd-export" };
            state.activeFocusReturnSelector = '[data-focus-id="rgpd-export-btn"]';
            renderApp();
          },
          text: "Exportar mis datos (JSON)",
        }),
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-danger",
          attrs: new Map([["data-focus-id", "rgpd-delete-btn"]]),
          onClick: () => {
            state.activeModal = { type: "rgpd-delete" };
            state.activeFocusReturnSelector = '[data-focus-id="rgpd-delete-btn"]';
            renderApp();
          },
          text: "Solicitar borrado de cuenta",
        }),
      ),
    );

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Perfil y privacidad" }]),
      el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", { className: "oak-h1", text: "Perfil y privacidad" }),
        msgArea,
        profileForm,
      ),
      rgpdCard,
    );
  }

  function renderWizardView(eventId, stage, query) {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView(
        "login",
        new URLSearchParams(`returnTo=${encodeURIComponent(`/inscripciones/${eventId}/${stage}`)}`),
      );
    }
    const override = renderContentStateOverride("el proceso de inscripción");
    if (override) {
      return override;
    }

    const event = state.events.find((e) => e.id === eventId);
    if (!event || getEffectiveEventStatus(event) !== "PUBLISHED") {
      return renderNotFoundView();
    }

    let draft = state.draftsByEventId.get(event.id);
    if (!draft) {
      const existingDraft = state.registrations.find(
        (r) => r.userId === account.id && r.eventId === event.id && r.status === "DRAFT",
      );
      const requestedModId = query.get("modalidadId");
      const initialMod =
        event.modalities.find((m) => m.id === requestedModId) ||
        event.modalities.find((m) => getEffectiveRemainingSpots(event, m) > 0) ||
        event.modalities.at(0);
      const profile = account.athleteProfile || {
        fullName: account.displayName,
        phone: "600 100 200",
        clubOrTeam: "",
        emergencyContact: "",
      };
      draft = {
        eventId: event.id,
        modalityId: existingDraft ? existingDraft.eventModalityId : initialMod.id,
        fullName: existingDraft ? existingDraft.participantName : profile.fullName,
        email: account.email || "deportista@oak-demo.invalid",
        phone: existingDraft ? existingDraft.participantPhone || "" : profile.phone || "",
        clubOrTeam: existingDraft ? existingDraft.clubOrTeam || "" : profile.clubOrTeam || "",
        emergencyContact: profile.emergencyContact || "",
        saveToProfile: false,
        step1Done: Boolean(existingDraft || requestedModId),
        step2Done: Boolean(existingDraft),
        step3Done: false,
        consentReg: false,
        consentComms: false,
        attempt: 1,
        guardWarning: "",
      };
      state.draftsByEventId.set(event.id, draft);
    }

    // Sequential step guard (AC-J04-01)
    if (stage === "datos" && !draft.step1Done) {
      draft.guardWarning = "Selecciona primero una modalidad antes de completar tus datos.";
      navigateTo(`#/inscripciones/${event.id}/modalidad`);
      return renderWizardView(eventId, "modalidad", query);
    }
    if (stage === "revision" && (!draft.step1Done || !draft.step2Done)) {
      draft.guardWarning = "Completa las etapas 1 y 2 antes de revisar tu inscripción.";
      const fallbackStage = draft.step1Done ? "datos" : "modalidad";
      navigateTo(`#/inscripciones/${event.id}/${fallbackStage}`);
      return renderWizardView(eventId, fallbackStage, query);
    }
    if (stage === "pago" && (!draft.step1Done || !draft.step2Done || !draft.step3Done)) {
      draft.guardWarning =
        "Debes revisar los datos y aceptar el reglamento obligatorio antes de ir al pago.";
      const fallbackStage = !draft.step1Done
        ? "modalidad"
        : !draft.step2Done
          ? "datos"
          : "revision";
      navigateTo(`#/inscripciones/${event.id}/${fallbackStage}`);
      return renderWizardView(eventId, fallbackStage, query);
    }

    const selectedMod =
      event.modalities.find((m) => m.id === draft.modalityId) || event.modalities.at(0);
    const activeTier = getActivePriceTier(selectedMod);
    const remainingSpots = getEffectiveRemainingSpots(event, selectedMod);

    const steps = [
      { key: "modalidad", num: 1, label: "1. Modalidad" },
      { key: "datos", num: 2, label: "2. Datos" },
      { key: "revision", num: 3, label: "3. Revisión" },
      { key: "pago", num: 4, label: "4. Pago" },
    ];
    const currentStepIdx = Math.max(1, steps.find((s) => s.key === stage)?.num || 4);
    const pct = stage === "resultado" ? 100 : currentStepIdx * 25;

    const stepper = el(
      "nav",
      {
        attrs: new Map([["aria-label", "Etapas de la inscripción"]]),
      },
      el(
        "ol",
        { className: "oak-stepper-list" },
        ...steps.map((step) => {
          const done = stage === "resultado" || step.num < currentStepIdx;
          const current = stage === step.key;
          const attrs = new Map();
          if (current) {
            attrs.set("aria-current", "step");
          }
          if (done) {
            attrs.set("data-step-state", "done");
          }
          return el(
            "li",
            { className: "oak-step-item", attrs },
            done ? createIcon("check-circle", 16) : null,
            el("span", {
              text: `${done ? "Completado: " : current ? "Paso actual: " : ""}${step.label}`,
            }),
          );
        }),
      ),
      el(
        "div",
        { className: "oak-progress-track", attrs: new Map([["aria-hidden", "true"]]) },
        el("div", {
          className: "oak-progress-fill",
          attrs: new Map([["data-pct", String(pct)]]),
        }),
      ),
    );

    const priceSummaryCard = el(
      "aside",
      {
        className: "oak-card oak-stack",
        attrs: new Map([["aria-label", "Resumen económico de inscripción"]]),
      },
      createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-08 (4 etapas)"),
      el("h2", { className: "oak-h3", text: event.title }),
      el("p", {
        className: "oak-text-secondary-raised",
        text: `${selectedMod.name} · ${formatDateShortMadrid(event.startsAtUtc)}`,
      }),
      el(
        "dl",
        { className: "oak-dl" },
        el(
          "div",
          { className: "oak-dl-row" },
          el("dt", { text: "Inscripción base" }),
          el("dd", { text: formatEurCents(activeTier.amountCents) }),
        ),
        el(
          "div",
          { className: "oak-dl-row" },
          el("dt", { text: "Gastos de gestión" }),
          el("dd", { text: formatEurCents(activeTier.managementFeeCents) }),
        ),
        el(
          "div",
          { className: "oak-dl-row oak-dl-total" },
          el("dt", { text: "Total a pagar" }),
          el("dd", {
            text:
              activeTier.totalCents === 0
                ? "0,00 EUR (Gratuita)"
                : formatEurCents(activeTier.totalCents),
          }),
        ),
      ),
      el("p", {
        className: "oak-text-secondary-raised",
        text:
          activeTier.totalCents === 0
            ? "Inscripción gratuita (0,00 EUR) — No se solicitará tarjeta."
            : "Importe verificado en servidor en euros. Borrador recuperable durante 7 días.",
      }),
    );

    const warningNotice = draft.guardWarning
      ? createAlert("warning", "Paso requerido", draft.guardWarning)
      : null;
    draft.guardWarning = "";

    let stagePanel;
    if (stage === "modalidad") {
      const radios = el("div", { className: "oak-stack", role: "radiogroup" });
      for (const mod of event.modalities) {
        const tier = getActivePriceTier(mod);
        const modSpots = getEffectiveRemainingSpots(event, mod);
        const disabled = modSpots === 0;
        const radio = el("input", {
          id: `wiz-mod-${mod.id}`,
          className: "oak-radio-input",
          type: "radio",
          name: "wiz-modality",
          value: mod.id,
          checked: mod.id === selectedMod.id,
          disabled,
          onChange: () => {
            draft.modalityId = mod.id;
            renderApp();
          },
        });
        radios.append(
          el(
            "label",
            { className: "oak-radio-row", htmlFor: `wiz-mod-${mod.id}` },
            radio,
            el("span", {
              text: `${mod.name} (${formatDistanceKm(mod.distanceMeters)}, ${tier.totalCents === 0 ? "0,00 EUR" : formatEurCents(tier.totalCents)}) — ${modSpots === 0 ? "Agotada" : `${modSpots} plazas`}`,
            }),
          ),
        );
      }

      const duplicate = state.registrations.find(
        (r) =>
          r.userId === account.id &&
          r.eventModalityId === selectedMod.id &&
          (r.status === "CONFIRMED" || r.status === "PENDING_PAYMENT"),
      );

      stagePanel = el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", { className: "oak-h1", text: "Elige tu modalidad" }),
        duplicate
          ? createAlert(
              "warning",
              "Ya tienes una inscripción activa en esta modalidad",
              `Código ${duplicate.registrationCode}. Puedes verla en Mis retos o elegir otra modalidad disponible.`,
              el("a", {
                className: "oak-btn oak-btn-secondary",
                href: "#/mis-retos",
                text: "Ir a Mis retos",
              }),
            )
          : null,
        radios,
        el(
          "div",
          { className: "oak-row-actions" },
          el("button", {
            type: "button",
            className: "oak-btn oak-btn-primary",
            disabled: remainingSpots === 0 || Boolean(duplicate),
            text: "Continuar a datos",
            onClick: () => {
              draft.step1Done = true;
              navigateTo(`#/inscripciones/${event.id}/datos`);
            },
          }),
          el("a", {
            className: "oak-btn oak-btn-secondary",
            href: `#/retos/${event.slug}`,
            text: "Volver a la ficha del reto",
          }),
          el("button", {
            type: "button",
            className: "oak-btn oak-btn-tertiary",
            text: "Guardar borrador y salir",
            onClick: () => {
              announcePolite("Borrador guardado durante 7 días.");
              navigateTo("#/mis-retos");
            },
          }),
        ),
      );
    } else if (stage === "datos") {
      const nameIn = el("input", {
        id: "wiz-fullName",
        className: "oak-input",
        type: "text",
        value: draft.fullName,
        required: true,
      });
      const phoneIn = el("input", {
        id: "wiz-phone",
        className: "oak-input",
        type: "tel",
        value: draft.phone,
        required: true,
        attrs: new Map([["aria-describedby", "wiz-phone-hint"]]),
      });
      const clubIn = el("input", {
        id: "wiz-club",
        className: "oak-input",
        type: "text",
        value: draft.clubOrTeam,
      });
      const emergIn = el("input", {
        id: "wiz-emerg",
        className: "oak-input",
        type: "text",
        value: draft.emergencyContact,
      });
      const saveProfCheck = el("input", {
        id: "wiz-save-prof",
        className: "oak-check-input",
        type: "checkbox",
        checked: draft.saveToProfile,
      });
      const errMount = el("div");

      stagePanel = el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", { className: "oak-h1", text: "Revisa tus datos de inscripción" }),
        createAlert(
          "info",
          "Precarga segura desde tu perfil (blocked_by_D1_09)",
          "Hemos cargado los datos de tu perfil para agilizar tu inscripción. Revísalos antes de continuar. No solicitamos DNI/NIE ni datos clínicos.",
        ),
        errMount,
        el(
          "form",
          {
            className: "oak-stack",
            attrs: new Map([["novalidate", "true"]]),
            onSubmit: (ev) => {
              ev.preventDefault();
              errMount.replaceChildren();
              const errs = [];
              if (!nameIn.value.trim()) {
                errs.push({
                  fieldId: "wiz-fullName",
                  message: "Indica el nombre completo del participante.",
                });
              }
              if (phoneIn.value.trim().length < 6) {
                errs.push({
                  fieldId: "wiz-phone",
                  message: "Indica un teléfono de contacto válido.",
                });
              }
              if (errs.length > 0) {
                const sum = createFormErrorSummary(errs, "wiz-datos-err");
                if (sum) {
                  errMount.append(sum);
                  sum.focus();
                }
                return;
              }
              draft.fullName = nameIn.value.trim();
              draft.phone = phoneIn.value.trim();
              draft.clubOrTeam = clubIn.value.trim();
              draft.emergencyContact = emergIn.value.trim();
              draft.saveToProfile = saveProfCheck.checked;
              draft.step2Done = true;
              if (draft.saveToProfile && account.athleteProfile) {
                account.athleteProfile.fullName = draft.fullName;
                account.athleteProfile.phone = draft.phone;
                account.athleteProfile.clubOrTeam = draft.clubOrTeam;
                account.athleteProfile.emergencyContact = draft.emergencyContact;
              }
              navigateTo(`#/inscripciones/${event.id}/revision`);
            },
          },
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "wiz-fullName",
              text: "Nombre completo (obligatorio)",
            }),
            nameIn,
          ),
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "wiz-email",
              text: "Correo electrónico (solo lectura)",
            }),
            el("input", {
              id: "wiz-email",
              className: "oak-input",
              type: "email",
              value: draft.email,
              readOnly: true,
            }),
          ),
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "wiz-phone",
              text: "Teléfono de contacto (obligatorio)",
            }),
            phoneIn,
            el("span", {
              id: "wiz-phone-hint",
              className: "oak-hint",
              text: "Ejemplo sintético: 600 112 233.",
            }),
          ),
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "wiz-club",
              text: "Club o equipo (opcional)",
            }),
            clubIn,
          ),
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "wiz-emerg",
              text: "Contacto de emergencia (opcional)",
            }),
            emergIn,
          ),
          el(
            "label",
            { className: "oak-check-row", htmlFor: "wiz-save-prof" },
            saveProfCheck,
            el("span", { text: "Guardar estos cambios también en mi perfil reutilizable" }),
          ),
          el(
            "div",
            { className: "oak-row-actions" },
            el("button", {
              type: "submit",
              className: "oak-btn oak-btn-primary",
              text: "Continuar a revisión",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/inscripciones/${event.id}/modalidad`,
              text: "Volver a modalidad",
            }),
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-tertiary",
              text: "Guardar borrador y salir",
              onClick: () => navigateTo("#/mis-retos"),
            }),
          ),
        ),
      );
    } else if (stage === "revision") {
      const regCheck = el("input", {
        id: "wiz-consent-reg",
        className: "oak-check-input",
        type: "checkbox",
        checked: draft.consentReg,
        required: true,
      });
      const commsCheck = el("input", {
        id: "wiz-consent-comms",
        className: "oak-check-input",
        type: "checkbox",
        checked: draft.consentComms,
      });
      const errMount = el("div");

      stagePanel = el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", { className: "oak-h1", text: "Revisa tu inscripción y confirma las condiciones" }),
        errMount,
        el(
          "dl",
          { className: "oak-dl" },
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Modalidad" }),
            el("dd", { text: selectedMod.name }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Participante" }),
            el("dd", { text: draft.fullName }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Teléfono" }),
            el("dd", { text: draft.phone }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Club" }),
            el("dd", { text: draft.clubOrTeam || "Independiente" }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Cancelación (D1-08)" }),
            el("dd", { text: event.cancellationPolicySummary }),
          ),
        ),
        el(
          "div",
          { className: "oak-row-actions" },
          el("a", {
            className: "oak-btn oak-btn-secondary",
            href: `#/inscripciones/${event.id}/datos`,
            text: "Editar datos del participante",
          }),
        ),
        el(
          "form",
          {
            className: "oak-stack",
            attrs: new Map([["novalidate", "true"]]),
            onSubmit: (ev) => {
              ev.preventDefault();
              errMount.replaceChildren();
              if (!regCheck.checked) {
                const sum = createFormErrorSummary(
                  [
                    {
                      fieldId: "wiz-consent-reg",
                      message:
                        "Debes aceptar el reglamento y la política de privacidad para continuar.",
                    },
                  ],
                  "wiz-rev-err",
                );
                if (sum) {
                  errMount.append(sum);
                  sum.focus();
                }
                return;
              }
              draft.consentReg = true;
              draft.consentComms = commsCheck.checked;
              draft.step3Done = true;
              state.consents.push({
                id: `c-${state.consents.length + 1}`,
                userId: account.id,
                purpose: "EVENT_REGULATION_ACCEPTANCE",
                version: "v1.0-synthetic",
                granted: true,
                actedAtUtc: REFERENCE_NOW_ISO,
                context: "revision_inscripcion",
              });
              navigateTo(`#/inscripciones/${event.id}/pago`);
            },
          },
          el(
            "label",
            { className: "oak-check-row", htmlFor: "wiz-consent-reg" },
            regCheck,
            el("span", {
              text: "He leído y acepto el reglamento de la prueba y la política de privacidad (obligatorio, ConsentRecord).",
            }),
          ),
          el(
            "label",
            { className: "oak-check-row", htmlFor: "wiz-consent-comms" },
            commsCheck,
            el("span", {
              text: "Deseo recibir avisos operativos de esta prueba (opcional, no premarcado).",
            }),
          ),
          el(
            "div",
            { className: "oak-row-actions" },
            el("button", {
              type: "submit",
              className: "oak-btn oak-btn-primary",
              text:
                activeTier.totalCents === 0
                  ? "Confirmar inscripción gratuita (0,00 EUR)"
                  : `Continuar al pago (${formatEurCents(activeTier.totalCents)})`,
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/inscripciones/${event.id}/datos`,
              text: "Volver a datos",
            }),
          ),
        ),
      );
    } else if (stage === "pago") {
      const paymentAlertMount = el("div");
      const executeCheckoutOutcome = (forcedOutcome) => {
        const outcome = forcedOutcome || state.paymentOutcome;
        paymentAlertMount.replaceChildren();
        if (outcome === "409_LAST_SLOT") {
          const conflict = createAlert(
            "danger",
            "Error 409 · La última plaza disponible se acaba de reservar",
            "No se ha realizado ningún cobro. Conservamos tu borrador y puedes elegir otra prueba abierta.",
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/explorar",
              text: "Explorar otras pruebas",
            }),
          );
          paymentAlertMount.append(conflict);
          announceAssertive(
            "La última plaza disponible se acaba de reservar. No se ha realizado ningún cobro.",
          );
          return;
        }

        const existingRegIdx = state.registrations.findIndex(
          (r) => r.userId === account.id && r.eventId === event.id && r.status === "DRAFT",
        );
        const newCode = `OAK-DEMO-2027-00${state.registrations.length + 10}`;
        const regRecord = {
          id: `70000000-0000-4000-8000-0000000000${state.registrations.length + 10}`,
          registrationCode: newCode,
          userId: account.id,
          eventId: event.id,
          eventModalityId: selectedMod.id,
          priceTierId: activeTier.id,
          status:
            activeTier.totalCents === 0 || outcome === "CONFIRMED"
              ? "CONFIRMED"
              : outcome === "PENDING_PAYMENT"
                ? "PENDING_PAYMENT"
                : "DRAFT",
          paymentStatus:
            activeTier.totalCents === 0
              ? "FREE_ZERO_EUR"
              : outcome === "CONFIRMED"
                ? "SUCCEEDED"
                : outcome === "PENDING_PAYMENT"
                  ? "REQUIRES_ACTION"
                  : "FAILED",
          unitAmountCents: activeTier.amountCents,
          feeCents: activeTier.managementFeeCents,
          totalCents: activeTier.totalCents,
          currency: "EUR",
          confirmedAtUtc:
            activeTier.totalCents === 0 || outcome === "CONFIRMED" ? REFERENCE_NOW_ISO : null,
          participantName: draft.fullName,
          participantEmail: draft.email,
          participantPhone: draft.phone,
          clubOrTeam: draft.clubOrTeam || null,
        };

        if (existingRegIdx >= 0) {
          state.registrations.splice(existingRegIdx, 1, regRecord);
        } else {
          state.registrations.push(regRecord);
        }
        state.lastCheckoutResult.set(event.id, regRecord);
        navigateTo(`#/inscripciones/${event.id}/resultado?registrationId=${regRecord.id}`);
      };

      stagePanel = el(
        "section",
        { className: "oak-card oak-stack" },
        el("h1", {
          className: "oak-h1",
          text:
            activeTier.totalCents === 0
              ? "Confirmar inscripción gratuita"
              : "Completar pago de inscripción (Stripe test)",
        }),
        createAlert(
          "info",
          activeTier.totalCents === 0
            ? "Confirmación atómica gratuita (0,00 EUR)"
            : "Reserva temporal de plaza (15 min) · Stripe Hosted Checkout modo test",
          activeTier.totalCents === 0
            ? "No se requiere tarjeta. Al confirmar se asigna tu plaza en transacción atómica."
            : `Idempotency-Key: reg:${event.id}:attempt:${draft.attempt}. Sin cobros reales ni dinero real en V1 (PENDING_D1_APPROVAL D1-08).`,
        ),
        paymentAlertMount,
        el(
          "div",
          { className: "oak-row-actions" },
          el("button", {
            type: "button",
            className: "oak-btn oak-btn-primary",
            text:
              activeTier.totalCents === 0
                ? "Confirmar inscripción gratuita (0,00 EUR)"
                : `Pagar con Stripe test (${formatEurCents(activeTier.totalCents)})`,
            onClick: () => executeCheckoutOutcome(),
          }),
          activeTier.totalCents > 0
            ? el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Simular fallo tarjeta test",
                onClick: () => executeCheckoutOutcome("FAILED"),
              })
            : null,
          activeTier.totalCents > 0
            ? el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Simular 409 última plaza",
                onClick: () => executeCheckoutOutcome("409_LAST_SLOT"),
              })
            : null,
          el("a", {
            className: "oak-btn oak-btn-tertiary",
            href: `#/inscripciones/${event.id}/revision`,
            text: "Volver a revisión",
          }),
        ),
      );
    } else {
      const reg =
        state.lastCheckoutResult.get(event.id) ||
        state.registrations.find((r) => r.userId === account.id && r.eventId === event.id);

      const forgedStatus = query.get("status");
      const forgedNotice =
        forgedStatus === "success" && (!reg || reg.status !== "CONFIRMED")
          ? createAlert(
              "warning",
              "Parámetro de URL ignorado (seguridad NT-16)",
              "El servidor consulta siempre el estado real persistido en BD y nunca confía en ?status=success en la URL.",
            )
          : null;

      if (!reg || reg.paymentStatus === "FAILED") {
        stagePanel = el(
          "section",
          { className: "oak-card oak-stack" },
          createStatusBadge("danger", "alert-circle", "Pago test no completado"),
          el("h1", { className: "oak-h1", text: "No se ha completado el pago" }),
          forgedNotice,
          el("p", {
            text: "La tarjeta de prueba ha sido rechazada o cancelada. No se ha realizado ningún cobro y conservamos tu borrador.",
          }),
          el(
            "div",
            { className: "oak-row-actions" },
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-primary",
              text: "Reintentar pago",
              onClick: () => {
                draft.attempt += 1;
                state.paymentOutcome = "CONFIRMED";
                navigateTo(`#/inscripciones/${event.id}/pago`);
              },
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/mis-retos",
              text: "Ir a Mis retos",
            }),
          ),
        );
      } else if (reg.status === "PENDING_PAYMENT") {
        stagePanel = el(
          "section",
          { className: "oak-card oak-stack" },
          createStatusBadge("warning", "alert-triangle", "PENDING_PAYMENT · Reserva 15 min"),
          el("h1", { className: "oak-h1", text: "Pago en confirmación" }),
          forgedNotice,
          el("p", {
            text: "Estamos esperando la confirmación verificada del webhook de Stripe test. No repitas el cobro.",
          }),
          el(
            "div",
            { className: "oak-row-actions" },
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-primary",
              text: "Actualizar estado (webhook recibido)",
              onClick: () => {
                reg.status = "CONFIRMED";
                reg.paymentStatus = "SUCCEEDED";
                reg.confirmedAtUtc = REFERENCE_NOW_ISO;
                renderApp();
              },
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/mis-retos",
              text: "Ir a Mis retos",
            }),
          ),
        );
      } else {
        stagePanel = el(
          "section",
          { className: "oak-card oak-stack" },
          createStatusBadge("success", "check-circle", "CONFIRMED · Inscripción confirmada"),
          el("h1", { className: "oak-h1", text: "Inscripción confirmada" }),
          el("p", {
            text: `Referencia de inscripción: ${reg.registrationCode}. Hemos enviado un resumen a tu correo (entorno de pruebas Resend sandbox) y ya puedes verlo en Mis retos.`,
          }),
          el(
            "dl",
            { className: "oak-dl" },
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Prueba" }),
              el("dd", { text: event.title }),
            ),
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Modalidad" }),
              el("dd", { text: selectedMod.name }),
            ),
            el(
              "div",
              { className: "oak-dl-row" },
              el("dt", { text: "Importe confirmado" }),
              el("dd", { text: formatEurCents(reg.totalCents) }),
            ),
          ),
          el(
            "div",
            { className: "oak-row-actions" },
            el("a", {
              className: "oak-btn oak-btn-primary",
              href: "#/mis-retos",
              text: "Ir a Mis retos",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/explorar",
              text: "Explorar otros retos",
            }),
          ),
        );
      }
    }

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([
        { label: "Inicio", href: "#/" },
        { label: event.title, href: `#/retos/${event.slug}` },
        { label: "Inscripción" },
      ]),
      stepper,
      warningNotice,
      el("div", { className: "oak-wizard-layout" }, stagePanel, priceSummaryCard),
    );
  }

  function renderMyChallengesSubnav(activeTab) {
    return el(
      "nav",
      {
        className: "oak-subnav",
        attrs: new Map([["aria-label", "Subnavegación de Mis retos"]]),
      },
      el(
        "a",
        {
          className: "oak-subnav-link",
          href: "#/mis-retos",
          attrs: activeTab === "registrations" ? new Map([["aria-current", "page"]]) : new Map(),
        },
        createIcon("flag", 18),
        el("span", { text: "Inscripciones" }),
      ),
      el(
        "a",
        {
          className: "oak-subnav-link",
          href: "#/mis-retos/favoritos",
          attrs: activeTab === "favourites" ? new Map([["aria-current", "page"]]) : new Map(),
        },
        createIcon("heart", 18),
        el("span", { text: "Favoritos (D1-07)" }),
      ),
    );
  }

  function renderMyChallengesView(subtab) {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView(
        "login",
        new URLSearchParams(
          `returnTo=${encodeURIComponent(subtab === "favourites" ? "/mis-retos/favoritos" : "/mis-retos")}`,
        ),
      );
    }
    const override = renderContentStateOverride("Mis retos");
    if (override) {
      return override;
    }

    if (subtab === "favourites") {
      const favIds = state.favourites.filter((f) => f.userId === account.id).map((f) => f.eventId);
      const favEvents = state.events.filter((e) => favIds.includes(e.id));

      return el(
        "div",
        { className: "oak-stack-lg" },
        createBreadcrumbs([
          { label: "Inicio", href: "#/" },
          { label: "Mis retos", href: "#/mis-retos" },
          { label: "Favoritos" },
        ]),
        el(
          "div",
          { className: "oak-row-actions" },
          el("h1", { className: "oak-h1", text: "Retos guardados" }),
          createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-07"),
        ),
        renderMyChallengesSubnav("favourites"),
        state.contentState === "empty" || favEvents.length === 0
          ? createAlert(
              "info",
              "Aún no tienes retos guardados en favoritos",
              "Guarda pruebas en Madrid desde Explorar para compararlas y decidir con calma.",
              el("a", {
                className: "oak-btn oak-btn-primary",
                href: "#/explorar",
                text: "Explorar retos en Madrid",
              }),
            )
          : el(
              "div",
              { className: "oak-grid-cards" },
              ...favEvents.map((evt, idx) => createEventCard(evt, `favlist-${idx}`)),
            ),
      );
    }

    const userRegs =
      state.contentState === "empty"
        ? []
        : state.registrations.filter((r) => r.userId === account.id);

    if (userRegs.length === 0) {
      return el(
        "div",
        { className: "oak-stack-lg" },
        createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Mis retos" }]),
        el("h1", { className: "oak-h1", text: "Mis retos" }),
        renderMyChallengesSubnav("registrations"),
        el(
          "section",
          { className: "oak-card oak-stack" },
          el("h2", { className: "oak-h2", text: "Tu primer reto empieza aquí" }),
          el("p", {
            text: "Explora pruebas de trail y running en la Comunidad de Madrid y guarda tus favoritas para decidir con calma.",
          }),
          el(
            "div",
            { className: "oak-row-actions" },
            el("a", {
              className: "oak-btn oak-btn-primary",
              href: "#/explorar",
              text: "Explorar retos en Madrid",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: "#/mis-retos/favoritos",
              text: "Ver retos guardados",
            }),
          ),
        ),
      );
    }

    const upcomingConfirmed = userRegs
      .filter((r) => {
        const ev = state.events.find((e) => e.id === r.eventId);
        return r.status === "CONFIRMED" && ev && Date.parse(ev.startsAtUtc) > REFERENCE_NOW_MS;
      })
      .sort((a, b) => {
        const evA = state.events.find((e) => e.id === a.eventId);
        const evB = state.events.find((e) => e.id === b.eventId);
        return Date.parse(evA.startsAtUtc) - Date.parse(evB.startsAtUtc);
      });

    const nextReg = upcomingConfirmed.at(0);
    let nextHero = null;
    if (nextReg) {
      const nextEvt = state.events.find((e) => e.id === nextReg.eventId);
      const nextMod = nextEvt?.modalities.find((m) => m.id === nextReg.eventModalityId);
      const daysLeft = Math.max(
        1,
        Math.round((Date.parse(nextEvt.startsAtUtc) - REFERENCE_NOW_MS) / 86400000),
      );
      nextHero = el(
        "section",
        { className: "oak-card-inverse oak-stack" },
        el(
          "div",
          { className: "oak-row-actions" },
          createStatusBadge("success", "flag", `Próximo reto · Faltan ${daysLeft} días`),
        ),
        el("h2", { className: "oak-h2", text: nextEvt.title }),
        el("p", {
          text: `${nextMod ? nextMod.name : ""} · ${formatDateTimeMadrid(nextEvt.startsAtUtc)} · ${nextEvt.locationName} (${nextEvt.municipality})`,
        }),
        el("p", {
          text: `Referencia de inscripción: ${nextReg.registrationCode} · Contacto: ${nextEvt.publicContactEmail} (Sin dorsal digital ni QR en V1 por decisión D0).`,
        }),
        el(
          "div",
          { className: "oak-row-actions" },
          el("a", {
            className: "oak-btn oak-btn-primary",
            href: `#/retos/${nextEvt.slug}`,
            text: "Consultar ficha y reglamento",
          }),
        ),
      );
    }

    const activeAndDrafts = userRegs.filter(
      (r) => r.status === "CONFIRMED" || r.status === "PENDING_PAYMENT" || r.status === "DRAFT",
    );
    const pastOrCancelled = userRegs.filter(
      (r) => r.status === "CANCELLED" || r.status === "REFUNDED",
    );

    const renderRegCard = (reg) => {
      const evt = state.events.find((e) => e.id === reg.eventId);
      const mod = evt?.modalities.find((m) => m.id === reg.eventModalityId);
      let bTone = "info";
      let bIcon = "info";
      let bLabel = reg.status;
      if (reg.status === "CONFIRMED") {
        bTone = "success";
        bIcon = "check-circle";
        bLabel = evt?.status === "COMPLETED" ? "Completada (Confirmada)" : "Confirmada";
      } else if (reg.status === "PENDING_PAYMENT") {
        bTone = "warning";
        bIcon = "alert-triangle";
        bLabel = "Pendiente de pago";
      } else if (reg.status === "DRAFT") {
        bTone = "info";
        bIcon = "info";
        bLabel = "Borrador guardado (7 días)";
      } else if (reg.status === "REFUNDED") {
        bTone = "disabled";
        bIcon = "rotate-cw";
        bLabel = "Reembolsada";
      } else if (reg.status === "CANCELLED") {
        bTone = "danger";
        bIcon = "alert-circle";
        bLabel = "Cancelada";
      }

      return el(
        "article",
        { className: "oak-card oak-stack" },
        el("div", { className: "oak-row-actions" }, createStatusBadge(bTone, bIcon, bLabel)),
        el("h3", { className: "oak-h3", text: evt ? evt.title : "Prueba" }),
        el(
          "dl",
          { className: "oak-dl" },
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Referencia de inscripción" }),
            el("dd", { text: reg.registrationCode }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Modalidad" }),
            el("dd", { text: mod ? mod.name : "-" }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Importe" }),
            el("dd", { text: formatEurCents(reg.totalCents) }),
          ),
        ),
        el(
          "div",
          { className: "oak-row-actions" },
          reg.status === "DRAFT" && evt
            ? el("a", {
                className: "oak-btn oak-btn-primary",
                href: `#/inscripciones/${evt.id}/datos`,
                text: "Continuar inscripción",
              })
            : null,
          reg.status === "PENDING_PAYMENT" && evt
            ? el("a", {
                className: "oak-btn oak-btn-primary",
                href: `#/inscripciones/${evt.id}/resultado?registrationId=${reg.id}`,
                text: "Revisar estado de pago",
              })
            : null,
          evt
            ? el("a", {
                className: "oak-btn oak-btn-secondary",
                href: `#/retos/${evt.slug}`,
                text: "Ver ficha del reto",
              })
            : null,
        ),
      );
    };

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Mis retos" }]),
      el("h1", { className: "oak-h1", text: "Mis retos" }),
      renderMyChallengesSubnav("registrations"),
      nextHero,
      el(
        "section",
        { className: "oak-stack", attrs: new Map([["aria-labelledby", "mr-activas"]]) },
        el("h2", {
          id: "mr-activas",
          className: "oak-h2",
          text: "Inscripciones activas y borradores recuperables",
        }),
        el("div", { className: "oak-grid-2" }, ...activeAndDrafts.map(renderRegCard)),
      ),
      pastOrCancelled.length > 0
        ? el(
            "section",
            { className: "oak-stack", attrs: new Map([["aria-labelledby", "mr-hist"]]) },
            el("h2", { id: "mr-hist", className: "oak-h2", text: "Canceladas o reembolsadas" }),
            el("div", { className: "oak-grid-2" }, ...pastOrCancelled.map(renderRegCard)),
          )
        : null,
    );
  }

  function renderTrajectoryView() {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView("login", new URLSearchParams("returnTo=/trayectoria"));
    }
    const override = renderContentStateOverride("tu trayectoria");
    if (override) {
      return override;
    }

    const completedRegs =
      state.contentState === "empty"
        ? []
        : state.registrations.filter((r) => {
            if (r.userId !== account.id || r.status !== "CONFIRMED") {
              return false;
            }
            const evt = state.events.find((e) => e.id === r.eventId);
            return Boolean(evt && evt.status === "COMPLETED");
          });

    if (completedRegs.length === 0) {
      return el(
        "div",
        { className: "oak-stack-lg" },
        createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Trayectoria" }]),
        el("h1", { className: "oak-h1", text: "Trayectoria" }),
        el(
          "section",
          { className: "oak-card oak-stack" },
          el("h2", { className: "oak-h2", text: "Cada salida suma en tu camino" }),
          el("p", {
            text: "Cuando completes tu primera prueba confirmada en la Comunidad de Madrid verás aquí tus retos finalizados, kilómetros y localidades recorridas, sin comparaciones competitivas.",
          }),
          el("a", {
            className: "oak-btn oak-btn-primary",
            href: "#/explorar",
            text: "Explorar retos en Madrid",
          }),
        ),
      );
    }

    let totalMeters = 0;
    const municipalities = new Set();
    for (const reg of completedRegs) {
      const evt = state.events.find((e) => e.id === reg.eventId);
      const mod = evt?.modalities.find((m) => m.id === reg.eventModalityId);
      if (evt) {
        municipalities.add(evt.municipality);
      }
      if (mod) {
        totalMeters += mod.distanceMeters;
      }
    }

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Trayectoria" }]),
      el("h1", { className: "oak-h1", text: "Trayectoria" }),
      el("p", {
        className: "oak-text-canvas-sub",
        text: "Calculado automáticamente en solo lectura con tus inscripciones confirmadas en pruebas finalizadas por su organización. Sin rankings, niveles ni datos biométricos.",
      }),
      el(
        "div",
        { className: "oak-grid-3" },
        el(
          "article",
          { className: "oak-card-inverse oak-stack" },
          el("span", { className: "oak-overline", text: "Retos completados" }),
          el("p", { className: "oak-metric-value", text: String(completedRegs.length) }),
          el("p", { text: "Inscripciones confirmadas en eventos completados" }),
        ),
        el(
          "article",
          { className: "oak-card-inverse oak-stack" },
          el("span", { className: "oak-overline", text: "Kilómetros acumulados" }),
          el("p", { className: "oak-metric-value", text: formatDistanceKm(totalMeters) }),
          el("p", { text: "Suma de distancia oficial de tus modalidades" }),
        ),
        el(
          "article",
          { className: "oak-card-inverse oak-stack" },
          el("span", { className: "oak-overline", text: "Localidades de Madrid" }),
          el("p", { className: "oak-metric-value", text: String(municipalities.size) }),
          el("p", { text: Array.from(municipalities).join(", ") }),
        ),
      ),
      el(
        "section",
        { className: "oak-card oak-stack" },
        el("h2", { className: "oak-h2", text: "Historial deportivo verificado" }),
        el(
          "ul",
          { className: "oak-stack" },
          ...completedRegs.map((reg) => {
            const evt = state.events.find((e) => e.id === reg.eventId);
            const mod = evt?.modalities.find((m) => m.id === reg.eventModalityId);
            return el(
              "li",
              { className: "oak-card oak-stack" },
              el(
                "div",
                { className: "oak-row-actions" },
                createStatusBadge("success", "check-circle", "Completado"),
              ),
              el("h3", { className: "oak-h3", text: evt ? evt.title : "-" }),
              el("p", {
                text: `${mod ? mod.name : "-"} (${formatDistanceKm(mod ? mod.distanceMeters : 0)}) · ${evt ? evt.municipality : "-"} · ${formatDateShortMadrid(evt ? evt.startsAtUtc : "")}`,
              }),
            );
          }),
        ),
      ),
    );
  }

  function renderProShell(activeKey, eventId, contentNode) {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView("login", new URLSearchParams("returnTo=/pro"));
    }
    if (!account.membership || account.membership.status !== "ACTIVE") {
      return renderForbiddenView(
        `Acceso exclusivo para miembros ACTIVE de una organización (estado actual: ${account.membership ? account.membership.status : "sin membresía"}).`,
      );
    }

    const org = getOrganizationById(account.membership.organizationId);
    const orgEvents = state.events.filter((e) => e.organizationId === org.id);
    const resolvedEvent =
      orgEvents.find((e) => e.id === eventId) ||
      orgEvents.find((e) => e.id === state.activeProEventId) ||
      orgEvents.at(0);
    if (resolvedEvent) {
      state.activeProEventId = resolvedEvent.id;
    }

    const targetEventId = resolvedEvent ? resolvedEvent.id : "";
    const proLinks = [
      { key: "summary", label: "Resumen", href: "#/pro", icon: "layout-dashboard" },
      { key: "events", label: "Eventos", href: "#/pro/eventos", icon: "calendar-days" },
      {
        key: "participants",
        label: "Participantes",
        href: targetEventId ? `#/pro/eventos/${targetEventId}/participantes` : "#/pro/eventos",
        icon: "users",
      },
      {
        key: "comms",
        label: "Comunicaciones",
        href: targetEventId ? `#/pro/eventos/${targetEventId}/comunicaciones` : "#/pro/eventos",
        icon: "mail",
      },
      {
        key: "analytics",
        label: "Analítica",
        href: targetEventId ? `#/pro/eventos/${targetEventId}/analitica` : "#/pro/eventos",
        icon: "bar-chart",
      },
    ];

    const navList = el(
      "ul",
      { className: "oak-pro-nav-list" },
      ...proLinks.map((item) =>
        el(
          "li",
          null,
          el(
            "a",
            {
              className: "oak-nav-link",
              href: item.href,
              attrs: activeKey === item.key ? new Map([["aria-current", "page"]]) : new Map(),
            },
            createIcon(item.icon, 20),
            el("span", { text: item.label }),
          ),
        ),
      ),
    );

    const sidebar = el(
      "aside",
      {
        className: "oak-pro-sidebar",
        attrs: new Map([["aria-label", "Navegación de organizador"]]),
      },
      el("span", { className: "oak-overline", text: "OAK Pro" }),
      el("p", { text: `${org.displayName} (${account.membership.orgRole})` }),
      el("hr", { className: "oak-divider-dark" }),
      el("nav", { attrs: new Map([["aria-label", "Menú espacio organizador"]]) }, navList),
      el("hr", { className: "oak-divider-dark" }),
      el("a", {
        className: "oak-nav-link",
        href: "#/",
        text: "Volver al portal deportista",
      }),
    );

    const mobileBar = el(
      "div",
      { className: "oak-pro-mobile-bar oak-card" },
      el(
        "div",
        null,
        el("strong", { text: org.displayName }),
        el("p", {
          className: "oak-text-secondary-raised",
          text: `Rol: ${account.membership.orgRole}`,
        }),
      ),
      el(
        "button",
        {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          attrs: new Map([["data-focus-id", "pro-drawer-btn"]]),
          onClick: () => {
            state.activeModal = { type: "pro-drawer", activeKey, targetEventId };
            state.activeFocusReturnSelector = '[data-focus-id="pro-drawer-btn"]';
            renderApp();
          },
        },
        createIcon("menu", 18),
        el("span", { text: "Menú organizador" }),
      ),
    );

    return el(
      "div",
      { className: "oak-stack" },
      mobileBar,
      el(
        "div",
        { className: "oak-pro-layout" },
        sidebar,
        el("div", { className: "oak-stack-lg" }, contentNode),
      ),
    );
  }

  function renderProInvitationView() {
    const msgMount = el("div");
    let expiredSim = false;
    return el(
      "section",
      { className: "oak-card oak-stack" },
      createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Invitación organizador" }]),
      createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-07 · Acceso cerrado"),
      el("h1", { className: "oak-h1", text: "Aceptar invitación de organización" }),
      el("p", {
        text: "El acceso a OAK Pro funciona únicamente por invitación cerrada de un solo uso (token SHA-256 con validez de 72 horas). No existe autoalta comercial abierta.",
      }),
      msgMount,
      el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-primary",
          text: "Confirmar y activar acceso organizador",
          onClick: () => {
            msgMount.replaceChildren();
            if (state.invitationRedeemed || expiredSim) {
              msgMount.append(
                createAlert(
                  "danger",
                  "Error 410 · Invitación caducada o ya consumida",
                  "Este enlace ya fue utilizado o superó las 72 horas. Solicita una nueva invitación al propietario de la organización.",
                ),
              );
              return;
            }
            state.invitationRedeemed = true;
            state.roleKey = "ORG_OWNER";
            navigateTo("#/pro");
          },
        }),
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          text: "Simular token expirado (410)",
          onClick: () => {
            expiredSim = true;
            msgMount.replaceChildren(
              createAlert(
                "danger",
                "Error 410 · Token expirado o inválido",
                "No se activó ninguna membresía ni se revelan datos de miembros existentes.",
              ),
            );
          },
        }),
      ),
    );
  }

  function renderProRoute(path) {
    const account = getActiveAccount();
    if (path === "/pro/invitacion") {
      return renderProInvitationView();
    }
    if (
      account.platformRole === "ANONYMOUS" ||
      !account.membership ||
      account.membership.status !== "ACTIVE"
    ) {
      return renderProShell("summary", null, el("div"));
    }

    const override = renderContentStateOverride("el espacio organizador");
    if (override) {
      return renderProShell("summary", null, override);
    }

    const org = getOrganizationById(account.membership.organizationId);
    const isViewer = account.membership.orgRole === "ORG_VIEWER";
    const orgEvents = state.events.filter((e) => e.organizationId === org.id);
    const orgEventIds = new Set(orgEvents.map((e) => e.id));

    if (path === "/pro") {
      let confirmedCount = 0;
      let grossCents = 0;
      for (const reg of state.registrations) {
        if (orgEventIds.has(reg.eventId) && reg.status === "CONFIRMED") {
          confirmedCount += 1;
          grossCents += reg.totalCents;
        }
      }
      const viewerBanner = isViewer
        ? createAlert(
            "info",
            "Modo solo lectura (ORG_VIEWER)",
            "Puedes consultar resumen, eventos, participantes y analítica de tu organización. Las acciones de crear, editar, publicar, exportar CSV y enviar briefing están bloqueadas (403).",
          )
        : null;

      return renderProShell(
        "summary",
        null,
        el(
          "div",
          { className: "oak-stack-lg" },
          el("h1", { className: "oak-h1", text: "Resumen de organización" }),
          viewerBanner,
          createAlert(
            "warning",
            "Importes en entorno de pruebas (Stripe test)",
            "Sin liquidaciones ni dinero real en V1. Cifras reconciliadas al céntimo solo con inscripciones CONFIRMED.",
          ),
          el(
            "div",
            { className: "oak-grid-3" },
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Eventos propios" }),
              el("p", { className: "oak-metric-value-light", text: String(orgEvents.length) }),
            ),
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Inscritos confirmados (seed)" }),
              el("p", { className: "oak-metric-value-light", text: String(confirmedCount) }),
            ),
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Ingresos test reconciliados" }),
              el("p", { className: "oak-metric-value-light", text: formatEurCents(grossCents) }),
            ),
          ),
          el(
            "section",
            { className: "oak-card oak-stack" },
            el("h2", { className: "oak-h2", text: "Acceso rápido por evento propio" }),
            el(
              "div",
              { className: "oak-row-actions" },
              ...orgEvents.slice(0, 3).map((evt) =>
                el("a", {
                  className: "oak-btn oak-btn-secondary",
                  href: `#/pro/eventos/${evt.id}`,
                  text: `Gestionar ${evt.title}`,
                }),
              ),
              !isViewer
                ? el("a", {
                    className: "oak-btn oak-btn-primary",
                    href: "#/pro/eventos/nuevo",
                    text: "Crear nuevo evento",
                  })
                : null,
            ),
          ),
        ),
      );
    }

    if (path === "/pro/eventos") {
      const desktopTable = el(
        "div",
        { className: "oak-desktop-table-wrap" },
        el(
          "table",
          { className: "oak-table" },
          el("caption", { text: `Eventos de ${org.displayName}` }),
          el(
            "thead",
            null,
            el(
              "tr",
              null,
              el("th", { attrs: new Map([["scope", "col"]]), text: "Evento" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Estado" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Municipio" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Acción" }),
            ),
          ),
          el(
            "tbody",
            null,
            ...orgEvents.map((evt) =>
              el(
                "tr",
                null,
                el("th", { attrs: new Map([["scope", "row"]]), text: evt.title }),
                el("td", { text: evt.status }),
                el("td", { text: evt.municipality }),
                el(
                  "td",
                  null,
                  el("a", {
                    className: "oak-btn oak-btn-secondary",
                    href: `#/pro/eventos/${evt.id}`,
                    text: "Abrir gestión",
                  }),
                ),
              ),
            ),
          ),
        ),
      );
      const mobileCards = el(
        "div",
        { className: "oak-mobile-table-cards" },
        ...orgEvents.map((evt) =>
          el(
            "article",
            { className: "oak-card oak-stack" },
            el("h3", { className: "oak-h3", text: evt.title }),
            el(
              "dl",
              { className: "oak-dl" },
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Estado" }),
                el("dd", { text: evt.status }),
              ),
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Municipio" }),
                el("dd", { text: evt.municipality }),
              ),
            ),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/pro/eventos/${evt.id}`,
              text: "Abrir gestión",
            }),
          ),
        ),
      );

      return renderProShell(
        "events",
        null,
        el(
          "div",
          { className: "oak-stack-lg" },
          el(
            "div",
            { className: "oak-row-actions" },
            el("h1", { className: "oak-h1", text: "Eventos" }),
            !isViewer
              ? el("a", {
                  className: "oak-btn oak-btn-primary",
                  href: "#/pro/eventos/nuevo",
                  text: "Crear nuevo evento",
                })
              : null,
          ),
          desktopTable,
          mobileCards,
        ),
      );
    }

    if (path === "/pro/eventos/nuevo") {
      if (isViewer) {
        return renderProShell(
          "events",
          null,
          renderForbiddenView("El rol ORG_VIEWER no puede crear nuevos eventos (403 FORBIDDEN)."),
        );
      }

      const titleIn = el("input", {
        id: "new-title",
        className: "oak-input",
        type: "text",
        required: true,
      });
      const discIn = el(
        "select",
        { id: "new-disc", className: "oak-select" },
        el("option", { value: "trail", text: "Trail" }),
        el("option", { value: "running", text: "Running" }),
      );
      const muniIn = el(
        "select",
        { id: "new-muni", className: "oak-select" },
        ...MADRID_MUNICIPALITIES.map((m) => el("option", { value: m, text: m })),
      );
      const capIn = el("input", {
        id: "new-cap",
        className: "oak-input",
        type: "number",
        value: "100",
        attrs: new Map([["min", "1"]]),
      });
      const priceIn = el("input", {
        id: "new-price",
        className: "oak-input",
        type: "number",
        value: "2000",
        attrs: new Map([["min", "0"]]),
      });
      const regIn = el("textarea", { id: "new-reg", className: "oak-textarea" });
      const mediaIn = el("input", {
        id: "new-media",
        className: "oak-input",
        type: "file",
        attrs: new Map([
          ["accept", ".webp,.avif,.jpeg,.jpg,.png"],
          ["aria-describedby", "new-media-hint"],
        ]),
      });
      const errMount = el("div");
      const mediaErrMount = el("div");

      mediaIn.addEventListener("change", () => {
        mediaErrMount.replaceChildren();
        const file = mediaIn.files && mediaIn.files.item(0);
        if (file && file.name.toLowerCase().endsWith(".svg")) {
          mediaErrMount.append(
            createAlert(
              "danger",
              "Archivo SVG rechazado por seguridad (NT-11)",
              "Usa WebP, AVIF, JPEG o PNG de hasta 5 MB. No se permiten archivos SVG.",
            ),
          );
          mediaIn.value = "";
        }
      });

      return renderProShell(
        "events",
        null,
        el(
          "section",
          { className: "oak-card oak-stack" },
          createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-10 / D1-12"),
          el("h1", { className: "oak-h1", text: "Nuevo evento" }),
          errMount,
          el(
            "form",
            {
              className: "oak-stack",
              attrs: new Map([["novalidate", "true"]]),
              onSubmit: (ev) => {
                ev.preventDefault();
                errMount.replaceChildren();
                if (!titleIn.value.trim()) {
                  const sum = createFormErrorSummary(
                    [{ fieldId: "new-title", message: "Introduce el título del borrador." }],
                    "new-evt-err",
                  );
                  if (sum) {
                    errMount.append(sum);
                    sum.focus();
                  }
                  return;
                }
                const newId = `40000000-0000-4000-8000-0000000000${state.events.length + 20}`;
                const cleanSlug = `${normalizeText(titleIn.value).replace(/[^a-z0-9]+/g, "-")}-${state.events.length + 1}`;
                state.events.push({
                  id: newId,
                  organizationId: org.id,
                  slug: cleanSlug,
                  title: titleIn.value.trim(),
                  discipline: discIn.value,
                  status: "DRAFT",
                  region: "Comunidad de Madrid",
                  municipality: muniIn.value,
                  locationName: `Salida ${muniIn.value}`,
                  startsAtUtc: "2027-10-10T07:30:00Z",
                  registrationClosesAtUtc: "2027-10-07T21:59:59Z",
                  timezone: "Europe/Madrid",
                  includesSummary: "Avituallamiento y seguro sintético.",
                  safetySummary: "Cobertura básica de prueba.",
                  regulationSummary: regIn.value.trim(),
                  cancellationPolicySummary: "Devolución hasta 7 días antes.",
                  publicContactEmail: org.publicContactEmail,
                  privateOpsNote: "Nota interna EventPrivateOps.",
                  modalities: [
                    {
                      id: `50000000-0000-4000-8000-0000000000${state.events.length + 30}`,
                      name: "Modalidad Única 10K",
                      distanceMeters: 10000,
                      elevationGainMeters: discIn.value === "trail" ? 350 : 40,
                      level: "MEDIO",
                      timeLimitMinutes: 120,
                      capacityLimit: Math.max(1, Number(capIn.value || 100)),
                      reservedCount: 0,
                      remainingSpots: Math.max(1, Number(capIn.value || 100)),
                      priceTiers: [
                        {
                          id: `60000000-0000-4000-8000-0000000000${state.events.length + 30}`,
                          label: "General",
                          amountCents: Math.max(0, Number(priceIn.value || 0)),
                          managementFeeCents: 100,
                          totalCents: Math.max(0, Number(priceIn.value || 0)) + 100,
                          currency: "EUR",
                          validFromUtc: "2026-11-01T00:00:00Z",
                          validUntilUtc: "2027-10-07T21:59:59Z",
                          maxQuantity: Math.max(1, Number(capIn.value || 100)),
                        },
                      ],
                    },
                  ],
                });
                navigateTo(`#/pro/eventos/${newId}`);
              },
            },
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "new-title",
                text: "Título del evento (obligatorio)",
              }),
              titleIn,
            ),
            el(
              "div",
              { className: "oak-grid-2" },
              el(
                "div",
                { className: "oak-field" },
                el("label", {
                  className: "oak-label",
                  htmlFor: "new-disc",
                  text: "Disciplina (D0: trail o running)",
                }),
                discIn,
              ),
              el(
                "div",
                { className: "oak-field" },
                el("label", {
                  className: "oak-label",
                  htmlFor: "new-muni",
                  text: "Municipio en Madrid (55 permitidos)",
                }),
                muniIn,
              ),
              el(
                "div",
                { className: "oak-field" },
                el("label", {
                  className: "oak-label",
                  htmlFor: "new-cap",
                  text: "Cupo inicial de plazas",
                }),
                capIn,
              ),
              el(
                "div",
                { className: "oak-field" },
                el("label", {
                  className: "oak-label",
                  htmlFor: "new-price",
                  text: "Tarifa base en céntimos EUR (INTEGER >= 0)",
                }),
                priceIn,
              ),
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "new-reg",
                text: "Reglamento (dejar vacío para probar bloqueo checklist 422)",
              }),
              regIn,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "new-media",
                text: "Imagen del reto (EventMedia seguro, D1-12)",
              }),
              mediaIn,
              el("span", {
                id: "new-media-hint",
                className: "oak-hint",
                text: "Formatos admitidos: WebP, AVIF, JPEG o PNG <= 5 MB. Archivos SVG rechazados.",
              }),
            ),
            mediaErrMount,
            el(
              "div",
              { className: "oak-row-actions" },
              el("button", {
                type: "submit",
                className: "oak-btn oak-btn-primary",
                text: "Guardar borrador",
              }),
              el("a", {
                className: "oak-btn oak-btn-secondary",
                href: "#/pro/eventos",
                text: "Volver a eventos",
              }),
            ),
          ),
        ),
      );
    }

    const parts = path.split("/").filter(Boolean);
    const evtId = parts.at(2) || "";
    const subRoute = parts.at(3) || "detalle";
    const event = state.events.find((e) => e.id === evtId);

    if (!event) {
      return renderProShell("events", null, renderNotFoundView());
    }
    if (event.organizationId !== org.id) {
      return renderProShell(
        "events",
        null,
        event.status === "DRAFT"
          ? renderNotFoundView()
          : renderForbiddenView(
              "Aislamiento multi-tenant: este evento pertenece a otra organización (403/404).",
            ),
      );
    }

    if (subRoute === "participantes") {
      const allRegs = state.registrations.filter((r) => r.eventId === event.id);
      const filteredRegs = allRegs.filter((r) => {
        if (
          state.participantsFilterModality &&
          r.eventModalityId !== state.participantsFilterModality
        ) {
          return false;
        }
        if (state.participantsFilterStatus && r.status !== state.participantsFilterStatus) {
          return false;
        }
        return true;
      });

      const modFilter = el(
        "select",
        {
          id: "part-mod-filter",
          className: "oak-select",
          onChange: (ev) => {
            state.participantsFilterModality = ev.target.value;
            renderApp();
          },
        },
        el("option", { value: "", text: "Todas las modalidades" }),
        ...event.modalities.map((m) => {
          const opt = el("option", { value: m.id, text: m.name });
          if (m.id === state.participantsFilterModality) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const statusFilter = el(
        "select",
        {
          id: "part-status-filter",
          className: "oak-select",
          onChange: (ev) => {
            state.participantsFilterStatus = ev.target.value;
            renderApp();
          },
        },
        el("option", { value: "", text: "Todos los estados" }),
        ...["CONFIRMED", "PENDING_PAYMENT", "DRAFT", "CANCELLED", "REFUNDED"].map((st) => {
          const opt = el("option", { value: st, text: st });
          if (st === state.participantsFilterStatus) {
            opt.selected = true;
          }
          return opt;
        }),
      );

      const csvSafeCell = (raw) => {
        const str = String(raw ?? "");
        const trimmed = str.trimStart();
        const neutralized =
          trimmed.startsWith("=") ||
          trimmed.startsWith("+") ||
          trimmed.startsWith("-") ||
          trimmed.startsWith("@") ||
          str.startsWith("\t") ||
          str.startsWith("\r")
            ? `'${str}`
            : str;
        return `"${neutralized.replace(/"/g, '""')}"`;
      };

      const desktopTable = el(
        "div",
        { className: "oak-desktop-table-wrap" },
        el(
          "table",
          { className: "oak-table" },
          el("caption", {
            text: `Participantes — ${event.title} (máx. 50 por página, sin DNI/salud D1-09)`,
          }),
          el(
            "thead",
            null,
            el(
              "tr",
              null,
              el("th", { attrs: new Map([["scope", "col"]]), text: "Código" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Participante" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Modalidad" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Estado" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Importe (EUR)" }),
              el("th", { attrs: new Map([["scope", "col"]]), text: "Club" }),
            ),
          ),
          el(
            "tbody",
            null,
            ...filteredRegs.map((r) => {
              const mod = event.modalities.find((m) => m.id === r.eventModalityId);
              return el(
                "tr",
                null,
                el("th", { attrs: new Map([["scope", "row"]]), text: r.registrationCode }),
                el("td", { text: r.participantName }),
                el("td", { text: mod ? mod.name : "-" }),
                el("td", { text: r.status }),
                el("td", { text: formatEurCents(r.totalCents) }),
                el("td", { text: r.clubOrTeam || "-" }),
              );
            }),
          ),
        ),
      );

      const mobileCards = el(
        "div",
        { className: "oak-mobile-table-cards" },
        ...filteredRegs.map((r) => {
          const mod = event.modalities.find((m) => m.id === r.eventModalityId);
          return el(
            "article",
            { className: "oak-card oak-stack" },
            el("h3", { className: "oak-h3", text: r.participantName }),
            el(
              "dl",
              { className: "oak-dl" },
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Código" }),
                el("dd", { text: r.registrationCode }),
              ),
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Modalidad" }),
                el("dd", { text: mod ? mod.name : "-" }),
              ),
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Estado" }),
                el("dd", { text: r.status }),
              ),
              el(
                "div",
                { className: "oak-dl-row" },
                el("dt", { text: "Importe" }),
                el("dd", { text: formatEurCents(r.totalCents) }),
              ),
            ),
          );
        }),
      );

      return renderProShell(
        "participants",
        event.id,
        el(
          "div",
          { className: "oak-stack-lg" },
          el("h1", { className: "oak-h1", text: `Participantes de ${event.title}` }),
          createStatusBadge(
            "warning",
            "lock",
            "blocked_by_D1_09 · Sin columna de DNI ni datos clínicos",
          ),
          el(
            "div",
            { className: "oak-card oak-grid-2" },
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "part-mod-filter",
                text: "Filtrar por modalidad",
              }),
              modFilter,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "part-status-filter",
                text: "Filtrar por estado",
              }),
              statusFilter,
            ),
          ),
          isViewer
            ? createAlert(
                "info",
                "Exportación CSV restringida para ORG_VIEWER (D1-10)",
                "Tu rol solo permite consulta en pantalla. La descarga masiva CSV devuelve 403.",
              )
            : el(
                "div",
                { className: "oak-stack" },
                el(
                  "button",
                  {
                    type: "button",
                    className: "oak-btn oak-btn-secondary",
                    onClick: () => {
                      const lines = [
                        "codigo,participante,estado,importe_eur,club",
                        ...filteredRegs.map((r) =>
                          [
                            csvSafeCell(r.registrationCode),
                            csvSafeCell(r.participantName),
                            csvSafeCell(r.status),
                            csvSafeCell(formatEurCents(r.totalCents)),
                            csvSafeCell(r.clubOrTeam || ""),
                          ].join(","),
                        ),
                      ];
                      state.lastCsvPreview = lines.join("\n");
                      state.auditLogs.push({
                        id: `aud-${state.auditLogs.length + 1}`,
                        createdAtUtc: REFERENCE_NOW_ISO,
                        actorRole: account.membership.orgRole,
                        action: "PARTICIPANTS_EXPORTED_CSV",
                        resourceId: event.id,
                        reason: "Exportación UTF-8 neutralizada (0 PII en AuditLog)",
                      });
                      announcePolite("Exportación CSV UTF-8 generada y registrada en AuditLog.");
                      renderApp();
                    },
                  },
                  createIcon("download", 18),
                  el("span", { text: "Exportar participantes (CSV)" }),
                ),
                state.lastCsvPreview
                  ? el(
                      "div",
                      { className: "oak-card oak-stack" },
                      el("strong", {
                        text: "Vista de salida CSV UTF-8 anti-formula injection (prefijo ' aplicado):",
                      }),
                      el("pre", { text: state.lastCsvPreview }),
                    )
                  : null,
              ),
          filteredRegs.length === 0
            ? createAlert(
                "info",
                "Aún no hay participantes que coincidan con este filtro",
                "Prueba a ampliar modalidad o estado.",
              )
            : el("div", { className: "oak-stack" }, desktopTable, mobileCards),
        ),
      );
    }

    if (subRoute === "comunicaciones") {
      const batches = state.briefingBatches.filter((b) => b.eventId === event.id);
      if (isViewer) {
        return renderProShell(
          "comms",
          event.id,
          el(
            "div",
            { className: "oak-stack-lg" },
            el("h1", { className: "oak-h1", text: `Comunicaciones de ${event.title}` }),
            renderForbiddenView(
              "El rol ORG_VIEWER no puede enviar briefings en sandbox (403 FORBIDDEN). Solo lectura de historial.",
            ),
          ),
        );
      }

      const subjIn = el("input", {
        id: "brief-subj",
        className: "oak-input",
        type: "text",
        value: `Briefing operativo — ${event.title}`,
        required: true,
      });
      const bodyIn = el("textarea", {
        id: "brief-body",
        className: "oak-textarea",
        value:
          "Recordatorio de hora de salida, material obligatorio y punto de encuentro en Madrid.",
        required: true,
      });
      const previewCheck = el("input", {
        id: "brief-confirm",
        className: "oak-check-input",
        type: "checkbox",
      });
      const errMount = el("div");
      let previewReady = false;

      return renderProShell(
        "comms",
        event.id,
        el(
          "div",
          { className: "oak-stack-lg" },
          el("h1", { className: "oak-h1", text: `Comunicaciones de ${event.title}` }),
          errMount,
          el(
            "section",
            { className: "oak-card oak-stack" },
            el("h2", { className: "oak-h2", text: "Nuevo briefing en Resend sandbox" }),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "brief-subj",
                text: "Asunto (obligatorio)",
              }),
              subjIn,
            ),
            el(
              "div",
              { className: "oak-field" },
              el("label", {
                className: "oak-label",
                htmlFor: "brief-body",
                text: "Contenido del briefing (obligatorio)",
              }),
              bodyIn,
            ),
            el(
              "label",
              { className: "oak-check-row", htmlFor: "brief-confirm" },
              previewCheck,
              el("span", {
                text: "He revisado la vista previa de destinatarios confirmados de este evento",
              }),
            ),
            el(
              "div",
              { className: "oak-row-actions" },
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Previsualizar briefing",
                onClick: () => {
                  previewReady = true;
                  errMount.replaceChildren(
                    createAlert(
                      "info",
                      `Vista previa lista: ${subjIn.value}`,
                      `Destinatarios confirmados del evento: 3 participantes · Proveedor: resend_sandbox.`,
                    ),
                  );
                },
              }),
              el("button", {
                type: "button",
                className: "oak-btn oak-btn-primary",
                text: "Confirmar y enviar briefing (entorno sandbox)",
                onClick: () => {
                  errMount.replaceChildren();
                  if (!previewReady || !previewCheck.checked) {
                    errMount.append(
                      createAlert(
                        "danger",
                        "Falta confirmación obligatoria",
                        "Pulsa Previsualizar briefing y marca la casilla de confirmación antes de enviar.",
                      ),
                    );
                    return;
                  }
                  state.briefingBatches.push({
                    id: `batch-demo-0${state.briefingBatches.length + 1}`,
                    eventId: event.id,
                    subject: subjIn.value.trim(),
                    sentCount: 3,
                    failedCount: 0,
                    recipients: [],
                  });
                  announcePolite("Briefing enviado en Resend sandbox con clave idempotente.");
                  renderApp();
                },
              }),
            ),
          ),
          el(
            "section",
            { className: "oak-card oak-stack" },
            el("h2", { className: "oak-h2", text: "Historial de lotes e idempotencia" }),
            ...batches.map((b) =>
              el(
                "article",
                { className: "oak-card oak-stack" },
                el("h3", { className: "oak-h3", text: b.subject }),
                el("p", {
                  text: `Enviados: ${b.sentCount} · Fallidos pendientes: ${b.failedCount} (clave idempotente UNIQUE por destinatario).`,
                }),
                b.failedCount > 0
                  ? el("button", {
                      type: "button",
                      className: "oak-btn oak-btn-secondary",
                      text: "Reintentar envíos fallidos sin duplicar SENT",
                      onClick: () => {
                        b.sentCount += b.failedCount;
                        b.failedCount = 0;
                        announcePolite("Reintentos completados sin duplicar envíos ya realizados.");
                        renderApp();
                      },
                    })
                  : null,
              ),
            ),
          ),
        ),
      );
    }

    if (subRoute === "analitica") {
      const totalCap = event.modalities.reduce((s, m) => s + m.capacityLimit, 0);
      const totalRes = event.modalities.reduce((s, m) => s + m.reservedCount, 0);
      const occPct = totalCap > 0 ? Math.round((totalRes / totalCap) * 100) : 0;
      const confirmedRevenue = state.registrations
        .filter((r) => r.eventId === event.id && r.status === "CONFIRMED")
        .reduce((s, r) => s + r.totalCents, 0);

      const vizSvg = svgEl(
        "svg",
        new Map([
          ["viewBox", "0 0 480 180"],
          ["width", "480"],
          ["height", "180"],
          ["role", "img"],
          ["aria-label", `Ocupación por modalidad de ${event.title}`],
        ]),
        svgEl(
          "line",
          new Map([
            ["x1", "40"],
            ["y1", "140"],
            ["x2", "450"],
            ["y2", "140"],
            ["stroke", "#42574D"],
            ["stroke-width", "2"],
          ]),
        ),
        svgEl(
          "line",
          new Map([
            ["x1", "40"],
            ["y1", "40"],
            ["x2", "450"],
            ["y2", "40"],
            ["stroke", "rgba(18, 55, 42, 0.18)"],
            ["stroke-width", "1"],
          ]),
        ),
        ...event.modalities.map((mod, idx) => {
          const pct = Math.round((mod.reservedCount / mod.capacityLimit) * 100);
          const barH = Math.max(8, Math.round((pct / 100) * 90));
          const x = 70 + idx * 140;
          const color = idx % 2 === 0 ? "#12372A" : "#9A340E";
          return svgEl(
            "g",
            null,
            svgEl(
              "rect",
              new Map([
                ["x", String(x)],
                ["y", String(140 - barH)],
                ["width", "64"],
                ["height", String(barH)],
                ["fill", color],
                ["rx", "4"],
              ]),
            ),
            svgEl(
              "circle",
              new Map([
                ["cx", String(x + 32)],
                ["cy", String(130 - barH)],
                ["r", "5"],
                ["fill", color],
              ]),
            ),
          );
        }),
      );

      return renderProShell(
        "analytics",
        event.id,
        el(
          "div",
          { className: "oak-stack-lg" },
          el("h1", { className: "oak-h1", text: `Analítica de ${event.title}` }),
          createAlert(
            "warning",
            "Importes en entorno de pruebas (Stripe test) — Sin liquidaciones ni dinero real en V1",
            "Solo se suman pagos SUCCEEDED vinculados a inscripciones CONFIRMED.",
          ),
          el(
            "div",
            { className: "oak-grid-3" },
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Plazas reservadas" }),
              el("p", { className: "oak-metric-value-light", text: `${totalRes} / ${totalCap}` }),
            ),
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Ocupación" }),
              el("p", { className: "oak-metric-value-light", text: `${occPct} %` }),
            ),
            el(
              "article",
              { className: "oak-card oak-stack" },
              el("span", { className: "oak-overline", text: "Ingresos test confirmados" }),
              el("p", {
                className: "oak-metric-value-light",
                text: formatEurCents(confirmedRevenue),
              }),
            ),
          ),
          el(
            "section",
            { className: "oak-card oak-stack" },
            el("h2", {
              className: "oak-h2",
              text: "Ocupación por modalidad (viz.* D1-05 + tabla equivalente)",
            }),
            vizSvg,
            el(
              "ul",
              { className: "oak-viz-legend" },
              ...event.modalities.map((m) =>
                el("li", {
                  className: "oak-viz-legend-item",
                  text: `${m.name}: ${m.reservedCount} de ${m.capacityLimit} (${Math.round((m.reservedCount / m.capacityLimit) * 100)} %)`,
                }),
              ),
            ),
          ),
        ),
      );
    }

    // Event detail / checklist / preview
    const checklistItems = [
      { label: "Título y municipio en Madrid", ok: Boolean(event.title && event.municipality) },
      { label: "Al menos 1 modalidad con cupo >= 1", ok: event.modalities.length > 0 },
      {
        label: "Tarifa PriceTier válida en EUR",
        ok: event.modalities.every((m) => m.priceTiers.length > 0),
      },
      {
        label: "Resumen de reglamento completo",
        ok: Boolean(event.regulationSummary && event.regulationSummary.trim()),
      },
      { label: "Correo de contacto institucional", ok: Boolean(event.publicContactEmail) },
    ];
    const missingItems = checklistItems.filter((c) => !c.ok);
    const checklistMsg = el("div");
    const capEditIn = el("input", {
      id: "pro-edit-cap",
      className: "oak-input",
      type: "number",
      value: String(event.modalities.at(0)?.capacityLimit || 100),
      readOnly: isViewer,
    });

    return renderProShell(
      "events",
      event.id,
      el(
        "div",
        { className: "oak-stack-lg" },
        el(
          "div",
          { className: "oak-row-actions" },
          el("h1", { className: "oak-h1", text: event.title }),
          createStatusBadge("brand", "info", event.status),
        ),
        checklistMsg,
        el(
          "section",
          { className: "oak-card oak-stack" },
          el("h2", { className: "oak-h2", text: "Checklist de publicación server-side (INV-02)" }),
          el(
            "ul",
            { className: "oak-stack" },
            ...checklistItems.map((ci) =>
              el(
                "li",
                { className: "oak-row-actions" },
                createStatusBadge(
                  ci.ok ? "success" : "warning",
                  ci.ok ? "check-circle" : "alert-triangle",
                  ci.ok ? "Completo" : "Pendiente",
                ),
                el("span", { text: ci.label }),
              ),
            ),
          ),
          !isViewer
            ? el(
                "div",
                { className: "oak-row-actions" },
                event.status === "DRAFT"
                  ? el("button", {
                      type: "button",
                      className: "oak-btn oak-btn-primary",
                      text: "Publicar evento",
                      onClick: () => {
                        checklistMsg.replaceChildren();
                        if (missingItems.length > 0) {
                          checklistMsg.append(
                            createAlert(
                              "danger",
                              "Error 422 · Checklist incompleto",
                              `Faltan requisitos antes de publicar: ${missingItems.map((m) => m.label).join("; ")}.`,
                            ),
                          );
                          return;
                        }
                        event.status = "PUBLISHED";
                        state.auditLogs.push({
                          id: `aud-${state.auditLogs.length + 1}`,
                          createdAtUtc: REFERENCE_NOW_ISO,
                          actorRole: account.membership.orgRole,
                          action: "EVENT_PUBLISHED",
                          resourceId: event.id,
                          reason: "Publicación validada por checklist",
                        });
                        renderApp();
                      },
                    })
                  : null,
                event.status === "PUBLISHED"
                  ? el("button", {
                      type: "button",
                      className: "oak-btn oak-btn-secondary",
                      text: "Cerrar inscripciones",
                      onClick: () => {
                        event.status = "CLOSED";
                        renderApp();
                      },
                    })
                  : null,
                event.status === "CLOSED"
                  ? el("button", {
                      type: "button",
                      className: "oak-btn oak-btn-secondary",
                      text: "Marcar como completado",
                      onClick: () => {
                        event.status = "COMPLETED";
                        renderApp();
                      },
                    })
                  : null,
                event.status !== "CANCELLED" && event.status !== "COMPLETED"
                  ? el("button", {
                      type: "button",
                      className: "oak-btn oak-btn-danger",
                      attrs: new Map([["data-focus-id", "cancel-event-btn"]]),
                      text: "Cancelar evento",
                      onClick: () => {
                        state.activeModal = { type: "cancel-event", eventId: event.id };
                        state.activeFocusReturnSelector = '[data-focus-id="cancel-event-btn"]';
                        renderApp();
                      },
                    })
                  : null,
              )
            : null,
        ),
        el(
          "section",
          { className: "oak-card oak-stack" },
          el("h2", {
            className: "oak-h2",
            text: "Control de cupos y protección con inscritos (AC-J06-05)",
          }),
          el(
            "div",
            { className: "oak-field" },
            el("label", {
              className: "oak-label",
              htmlFor: "pro-edit-cap",
              text: `Cupo de ${event.modalities.at(0)?.name} (reservadas: ${event.modalities.at(0)?.reservedCount})`,
            }),
            capEditIn,
          ),
          !isViewer
            ? el("button", {
                type: "button",
                className: "oak-btn oak-btn-secondary",
                text: "Guardar cupo",
                onClick: () => {
                  checklistMsg.replaceChildren();
                  const mod = event.modalities.at(0);
                  const nextCap = Number(capEditIn.value);
                  if (mod && nextCap < mod.reservedCount) {
                    checklistMsg.append(
                      createAlert(
                        "danger",
                        "Error 409 CONFLICT · Edición incompatible",
                        `No puedes reducir el cupo (${nextCap}) por debajo de las ${mod.reservedCount} plazas ya reservadas.`,
                      ),
                    );
                    return;
                  }
                  if (mod) {
                    mod.capacityLimit = nextCap;
                    mod.remainingSpots = nextCap - mod.reservedCount;
                  }
                  checklistMsg.append(
                    createAlert("success", "Cupo actualizado", "Cambio registrado en AuditLog."),
                  );
                },
              })
            : null,
        ),
        el(
          "section",
          { className: "oak-card oak-stack" },
          el("h2", {
            className: "oak-h2",
            text: "Vista previa pública equivalente (sin notas privadas)",
          }),
          createAlert(
            "info",
            event.status === "DRAFT"
              ? "Vista previa de borrador — aún no visible al público"
              : "Coincidencia exacta con la ficha pública /retos/:slug",
            `${event.title} · ${event.municipality} · ${getMinPriceText(event)} · ${event.publicContactEmail}.`,
          ),
          el(
            "div",
            { className: "oak-row-actions" },
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/pro/eventos/${event.id}/participantes`,
              text: "Ver participantes",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/pro/eventos/${event.id}/comunicaciones`,
              text: "Comunicaciones",
            }),
            el("a", {
              className: "oak-btn oak-btn-secondary",
              href: `#/pro/eventos/${event.id}/analitica`,
              text: "Analítica",
            }),
          ),
        ),
      ),
    );
  }

  function renderSupportView() {
    const account = getActiveAccount();
    if (account.platformRole === "ANONYMOUS") {
      return renderAuthView("login", new URLSearchParams("returnTo=/soporte"));
    }
    if (account.platformRole !== "ADMIN" || !account.mfaVerified) {
      return renderForbiddenView(
        "Acceso exclusivo para cuentas ADMIN con MFA verificado (AC-J08-01). Sin búsqueda abierta de PII ni impersonación.",
      );
    }
    const override = renderContentStateOverride("la consola de soporte");
    if (override) {
      return override;
    }

    const codeIn = el("input", {
      id: "sup-code",
      className: "oak-input",
      type: "text",
      required: true,
      attrs: new Map([["aria-describedby", "sup-code-hint"]]),
    });
    const reasonIn = el("input", {
      id: "sup-reason",
      className: "oak-input",
      type: "text",
      required: true,
      attrs: new Map([["aria-describedby", "sup-reason-hint"]]),
    });
    const errMount = el("div");

    const form = el(
      "form",
      {
        className: "oak-stack",
        attrs: new Map([["novalidate", "true"]]),
        onSubmit: (ev) => {
          ev.preventDefault();
          state.lastSupportError = "";
          const rawCode = codeIn.value.trim();
          const rawReason = reasonIn.value.trim();
          const errs = [];
          if (!rawCode || rawCode.includes("%") || rawCode.includes("@")) {
            errs.push({
              fieldId: "sup-code",
              message:
                "Introduce un registrationCode exacto (ej. OAK-DEMO-2027-0003) o UUID. Prohibida búsqueda abierta o por correo.",
            });
          }
          if (!rawReason) {
            errs.push({
              fieldId: "sup-reason",
              message:
                "El motivo operativo es obligatorio para registrar la auditoría en AuditLog.",
            });
          }
          if (errs.length > 0) {
            errMount.replaceChildren();
            const sum = createFormErrorSummary(errs, "sup-err-sum");
            if (sum) {
              errMount.append(sum);
              sum.focus();
            }
            return;
          }
          const found = state.registrations.find(
            (r) => r.registrationCode.toUpperCase() === rawCode.toUpperCase() || r.id === rawCode,
          );
          state.auditLogs.push({
            id: `aud-${state.auditLogs.length + 1}`,
            createdAtUtc: REFERENCE_NOW_ISO,
            actorRole: "ADMIN",
            action: "ADMIN_LOOKUP_BY_ID",
            resourceId: found ? found.id : rawCode,
            reason: rawReason,
          });
          if (!found) {
            state.lastSupportLookup = null;
            state.lastSupportError = "No existe ninguna inscripción exacta con ese identificador.";
          } else {
            state.lastSupportLookup = found;
          }
          renderApp();
        },
      },
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: "sup-code",
          text: "Código exacto o UUID de inscripción (obligatorio)",
        }),
        codeIn,
        el("span", {
          id: "sup-code-hint",
          className: "oak-hint",
          text: "Ejemplo válido: OAK-DEMO-2027-0003 o OAK-DEMO-2027-0005. Prohibido usar comodines o correo.",
        }),
      ),
      el(
        "div",
        { className: "oak-field" },
        el("label", {
          className: "oak-label",
          htmlFor: "sup-reason",
          text: "Motivo de la consulta (obligatorio)",
        }),
        reasonIn,
        el("span", {
          id: "sup-reason-hint",
          className: "oak-hint",
          text: "No introduzcas datos personales en el motivo; queda registrado en AuditLog inmutable.",
        }),
      ),
      el("button", {
        type: "submit",
        className: "oak-btn oak-btn-primary",
        text: "Consultar inscripción",
      }),
    );

    let resultCard = null;
    if (state.lastSupportError) {
      resultCard = createAlert("warning", "Identificador no encontrado", state.lastSupportError);
    } else if (state.lastSupportLookup) {
      const reg = state.lastSupportLookup;
      const evt = state.events.find((e) => e.id === reg.eventId);
      resultCard = el(
        "section",
        { className: "oak-card oak-stack" },
        createStatusBadge("success", "shield", "Consulta puntual auditada en AuditLog (0 PII)"),
        el("h2", { className: "oak-h2", text: `Detalle de ${reg.registrationCode}` }),
        el(
          "dl",
          { className: "oak-dl" },
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Evento" }),
            el("dd", { text: evt ? evt.title : "-" }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Estado inscripción (solo lectura)" }),
            el("dd", { text: reg.status }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Estado pago Stripe test (solo lectura)" }),
            el("dd", { text: reg.paymentStatus }),
          ),
          el(
            "div",
            { className: "oak-dl-row" },
            el("dt", { text: "Importe total (solo lectura)" }),
            el("dd", { text: formatEurCents(reg.totalCents) }),
          ),
        ),
        createAlert(
          "info",
          "Campos financieros y de cupo en modo solo lectura (AC-J08-04)",
          "Los pagos y reservas se actualizan únicamente mediante eventos verificados de pasarela o caducidad automática. Sin impersonación silenciosa de usuario (AC-J08-03).",
        ),
      );
    }

    return el(
      "div",
      { className: "oak-stack-lg" },
      createBreadcrumbs([{ label: "Inicio", href: "#/" }, { label: "Soporte administrativo" }]),
      el(
        "section",
        { className: "oak-card oak-stack" },
        el(
          "div",
          { className: "oak-row-actions" },
          createStatusBadge("brand", "shield", "Sesión de soporte: ADMIN (MFA verificado)"),
          createStatusBadge("warning", "info", "PENDING_D1_APPROVAL · D1-07"),
        ),
        el("h1", { className: "oak-h1", text: "Consulta puntual de soporte" }),
        errMount,
        form,
      ),
      resultCard,
    );
  }

  function closeModal() {
    const returnSel = state.activeFocusReturnSelector;
    state.activeModal = null;
    state.activeFocusReturnSelector = null;
    renderApp();
    if (returnSel) {
      const target = document.querySelector(returnSel);
      if (target instanceof HTMLElement) {
        target.focus();
      }
    }
  }

  function renderActiveModal() {
    if (!state.activeModal) {
      return null;
    }
    const modal = state.activeModal;
    const isSheet = modal.type === "explore-filters";
    let titleText = "Ventana";
    let bodyContent = el("div");
    let footerContent = el("button", {
      type: "button",
      className: "oak-btn oak-btn-secondary",
      text: "Cerrar",
      onClick: closeModal,
    });

    if (modal.type === "explore-filters") {
      titleText = "Filtrar retos en la Comunidad de Madrid";
      const modalQuery = new URLSearchParams(modal.queryString || "");
      bodyContent = buildExploreFilterForm(modalQuery, "mob", () => {
        state.activeModal = null;
      });
      footerContent = el("button", {
        type: "button",
        className: "oak-btn oak-btn-secondary",
        text: "Cerrar filtros",
        onClick: closeModal,
      });
    } else if (modal.type === "d1-checklist") {
      titleText = "Estado Gate D1 · 14 ítems PENDING_D1_APPROVAL";
      bodyContent = el(
        "div",
        { className: "oak-stack" },
        el("p", {
          text: "Este prototipo aplica valores recomendados para validación en P1-012. Ninguno queda auto-aprobado.",
        }),
        el(
          "ul",
          { className: "oak-stack" },
          ...D1_DECISIONS.map((d) =>
            el(
              "li",
              { className: "oak-row-actions" },
              createStatusBadge("warning", "info", `${d.id} · ${d.status}`),
              el("span", { text: d.label }),
            ),
          ),
        ),
      );
    } else if (modal.type === "rgpd-export") {
      const acc = getActiveAccount();
      titleText = "Exportación de datos personales (JSON)";
      const payload = JSON.stringify(
        {
          account: {
            email: acc.email,
            displayName: acc.displayName,
            platformRole: acc.platformRole,
          },
          athleteProfile: acc.athleteProfile,
          documentNumber: null,
          blockedByD1_09: true,
        },
        null,
        2,
      );
      bodyContent = el(
        "div",
        { className: "oak-stack" },
        el("p", { text: "Datos sintéticos listos para descarga (auditado GDPR_DATA_EXPORTED)." }),
        el("pre", { text: payload }),
      );
    } else if (modal.type === "rgpd-delete") {
      const acc = getActiveAccount();
      titleText = "Confirmar solicitud de borrado de cuenta (RGPD)";
      bodyContent = el(
        "div",
        { className: "oak-stack" },
        acc.membership && acc.membership.orgRole === "ORG_OWNER"
          ? createAlert(
              "danger",
              "Error 409 · Único ORG_OWNER activo",
              "Debes designar otro propietario en tu organización antes de suprimir tu cuenta.",
            )
          : el("p", {
              text: "Al confirmar se anonimizará tu cuenta (@anon.oak.invalid) y se eliminarán favoritos y borradores, preservando registros contables sin PII.",
            }),
      );
      footerContent = el(
        "div",
        { className: "oak-row-actions" },
        !(acc.membership && acc.membership.orgRole === "ORG_OWNER")
          ? el("button", {
              type: "button",
              className: "oak-btn oak-btn-danger",
              text: "Confirmar anonimización de cuenta",
              onClick: () => {
                state.roleKey = "ANONYMOUS";
                state.activeModal = null;
                announcePolite("Cuenta anonimizada en simulación RGPD.");
                navigateTo("#/");
              },
            })
          : null,
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          text: "Cancelar y volver al perfil",
          onClick: closeModal,
        }),
      );
    } else if (modal.type === "pro-drawer") {
      titleText = "Menú organizador OAK Pro";
      const evtId = modal.targetEventId;
      const links = [
        ["Resumen", "#/pro"],
        ["Eventos", "#/pro/eventos"],
        ["Participantes", evtId ? `#/pro/eventos/${evtId}/participantes` : "#/pro/eventos"],
        ["Comunicaciones", evtId ? `#/pro/eventos/${evtId}/comunicaciones` : "#/pro/eventos"],
        ["Analítica", evtId ? `#/pro/eventos/${evtId}/analitica` : "#/pro/eventos"],
        ["Volver al portal deportista", "#/"],
      ];
      bodyContent = el(
        "nav",
        { attrs: new Map([["aria-label", "Menú móvil de organizador"]]) },
        el(
          "ul",
          { className: "oak-stack" },
          ...links.map(([label, href]) =>
            el(
              "li",
              null,
              el("a", {
                className: "oak-btn oak-btn-secondary",
                href,
                text: label,
                onClick: () => {
                  state.activeModal = null;
                },
              }),
            ),
          ),
        ),
      );
    } else if (modal.type === "cancel-event") {
      titleText = "Confirmar cancelación de evento";
      const reasonInput = el("input", {
        id: "cancel-evt-reason",
        className: "oak-input",
        type: "text",
        required: true,
      });
      const errBox = el("div");
      bodyContent = el(
        "div",
        { className: "oak-stack" },
        el("p", {
          text: "Esta acción marca el evento como CANCELLED y registra el motivo obligatorio en AuditLog.",
        }),
        errBox,
        el(
          "div",
          { className: "oak-field" },
          el("label", {
            className: "oak-label",
            htmlFor: "cancel-evt-reason",
            text: "Motivo de cancelación (obligatorio)",
          }),
          reasonInput,
        ),
      );
      footerContent = el(
        "div",
        { className: "oak-row-actions" },
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-danger",
          text: "Confirmar cancelación de evento",
          onClick: () => {
            if (!reasonInput.value.trim()) {
              errBox.replaceChildren(
                createAlert(
                  "danger",
                  "Motivo obligatorio",
                  "Indica el motivo auditado antes de cancelar.",
                ),
              );
              return;
            }
            const evt = state.events.find((e) => e.id === modal.eventId);
            if (evt) {
              evt.status = "CANCELLED";
            }
            closeModal();
          },
        }),
        el("button", {
          type: "button",
          className: "oak-btn oak-btn-secondary",
          text: "Mantener evento activo",
          onClick: closeModal,
        }),
      );
    }

    const dialog = el(
      "div",
      {
        className: isSheet ? "oak-dialog oak-dialog-sheet" : "oak-dialog",
        role: "dialog",
        attrs: new Map([
          ["aria-modal", "true"],
          ["aria-labelledby", "oak-dialog-title"],
        ]),
      },
      el(
        "div",
        { className: "oak-dialog-header" },
        el("h2", { id: "oak-dialog-title", className: "oak-h3", text: titleText }),
        el(
          "button",
          {
            type: "button",
            className: "oak-icon-btn",
            attrs: new Map([["aria-label", isSheet ? "Cerrar filtros" : "Cerrar ventana"]]),
            onClick: closeModal,
          },
          createIcon("close", 24),
        ),
      ),
      el("div", { className: "oak-dialog-body" }, bodyContent),
      el("div", { className: "oak-dialog-footer" }, footerContent),
    );

    const backdrop = el(
      "div",
      {
        className: isSheet ? "oak-backdrop oak-backdrop-sheet" : "oak-backdrop",
        onClick: (ev) => {
          if (ev.target === backdrop) {
            closeModal();
          }
        },
      },
      dialog,
    );

    return backdrop;
  }

  function updateDocumentTitle(routePath) {
    if (routePath === "/") {
      document.title = "Inicio — Retos de trail y running en Madrid | OAK";
    } else if (routePath === "/explorar") {
      document.title = "Explorar retos en la Comunidad de Madrid | OAK";
    } else if (routePath.startsWith("/retos/")) {
      document.title = "Ficha del reto | OAK";
    } else if (routePath === "/entrar") {
      document.title = "Entrar en tu cuenta | OAK";
    } else if (routePath === "/registro") {
      document.title = "Crear cuenta de deportista | OAK";
    } else if (routePath === "/recuperar-acceso") {
      document.title = "Recuperar acceso a tu cuenta | OAK";
    } else if (routePath === "/perfil") {
      document.title = "Perfil y privacidad | OAK";
    } else if (routePath.startsWith("/inscripciones/")) {
      document.title = "Proceso de inscripción | OAK";
    } else if (routePath === "/mis-retos/favoritos") {
      document.title = "Mis retos guardados — Favoritos | OAK";
    } else if (routePath === "/mis-retos") {
      document.title = "Mis retos | OAK";
    } else if (routePath === "/trayectoria") {
      document.title = "Trayectoria | OAK";
    } else if (routePath.startsWith("/pro")) {
      document.title = "Espacio organizador | OAK Pro";
    } else if (routePath === "/soporte") {
      document.title = "Soporte administrativo | OAK";
    } else {
      document.title = "Página no encontrada | OAK";
    }
  }

  function renderMainContent(routePath, query) {
    if (routePath === "/") {
      return renderHomeView();
    }
    if (routePath === "/explorar") {
      return renderExploreView(query);
    }
    if (routePath.startsWith("/retos/")) {
      const slug = routePath.slice("/retos/".length);
      return renderEventDetailView(slug);
    }
    if (routePath === "/entrar") {
      return renderAuthView("login", query);
    }
    if (routePath === "/registro") {
      return renderAuthView("register", query);
    }
    if (routePath === "/recuperar-acceso") {
      return renderAuthView("recover", query);
    }
    if (routePath === "/perfil") {
      return renderProfileView();
    }
    if (routePath.startsWith("/inscripciones/")) {
      const parts = routePath.split("/").filter(Boolean);
      const eventId = parts.at(1) || "";
      const stage = parts.at(2) || "modalidad";
      if (["modalidad", "datos", "revision", "pago", "resultado"].includes(stage)) {
        return renderWizardView(eventId, stage, query);
      }
      return renderNotFoundView();
    }
    if (routePath === "/mis-retos") {
      return renderMyChallengesView("registrations");
    }
    if (routePath === "/mis-retos/favoritos") {
      return renderMyChallengesView("favourites");
    }
    if (routePath === "/trayectoria") {
      return renderTrajectoryView();
    }
    if (routePath === "/pro" || routePath.startsWith("/pro/")) {
      return renderProRoute(routePath);
    }
    if (routePath === "/soporte") {
      return renderSupportView();
    }
    return renderNotFoundView();
  }

  function renderApp() {
    const appRoot = document.getElementById("oak-app");
    if (!appRoot) {
      return;
    }
    const { path, query } = parseRoute();
    updateDocumentTitle(path);

    const shellContent = el("div", { className: "oak-app-shell" });
    shellContent.append(renderGovernanceBar(), renderHeader(path));

    const mainClass = path.startsWith("/inscripciones/")
      ? "oak-main oak-main-no-bottom-nav"
      : "oak-main";
    const staleNotice =
      state.contentState === "stale"
        ? createAlert(
            "warning",
            "Datos potencialmente desactualizados (Europe/Madrid)",
            "Esta vista muestra información consultada hace 5 minutos. Pulsa Actualizar estado para comprobar cupos e importes en vivo.",
            el("button", {
              type: "button",
              className: "oak-btn oak-btn-secondary",
              text: "Actualizar estado",
              onClick: () => {
                state.contentState = "normal";
                announcePolite("Datos actualizados.");
                renderApp();
              },
            }),
          )
        : null;

    const main = el(
      "main",
      {
        id: "contenido-principal",
        className: mainClass,
        tabIndex: -1,
      },
      el("div", { className: "oak-container" }, staleNotice, renderMainContent(path, query)),
    );
    shellContent.append(main);

    const bottomNav = renderMobileBottomNav(path);
    if (bottomNav) {
      shellContent.append(bottomNav);
    }
    shellContent.append(renderFooter());

    const modalNode = renderActiveModal();
    if (modalNode) {
      shellContent.setAttribute("aria-hidden", "true");
      shellContent.setAttribute("inert", "");
      appRoot.replaceChildren(shellContent, modalNode);
      const firstFocusable = modalNode.querySelector(
        "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])",
      );
      if (firstFocusable instanceof HTMLElement) {
        firstFocusable.focus();
      }
    } else {
      appRoot.replaceChildren(shellContent);
    }
  }

  document.addEventListener("keydown", (ev) => {
    if (!state.activeModal) {
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeModal();
      return;
    }
    if (ev.key === "Tab") {
      const dialog = document.querySelector(".oak-dialog");
      if (!dialog) {
        return;
      }
      const focusables = Array.from(
        dialog.querySelectorAll(
          "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      ).filter((node) => node instanceof HTMLElement && node.offsetParent !== null);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables.at(0);
      const last = focusables.at(-1);
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener("click", (ev) => {
    const target = ev.target;
    if (target instanceof HTMLAnchorElement && target.classList.contains("oak-skip-link")) {
      ev.preventDefault();
      const main = document.getElementById("contenido-principal");
      if (main instanceof HTMLElement) {
        main.focus();
        main.scrollIntoView({ behavior: isReducedMotion() ? "auto" : "auto" });
      }
    }
  });

  window.addEventListener("hashchange", () => {
    if (window.location.hash !== "#contenido-principal") {
      state.activeModal = null;
      renderApp();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderApp);
  } else {
    renderApp();
  }
})();
