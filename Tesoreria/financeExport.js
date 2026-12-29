// Exportación a Excel de Tesorería (S9: separado de financeHelpers.js para que la librería de Excel
// se descargue solo al tocar "Exportar Excel"). Código movido SIN cambios.
import * as XLSX from "xlsx";
import {
  formatEntityType,
  formatMovementDirection,
  getCheckStatusLabel,
  getExpenseKindLabel,
  getExpenseScopeLabel,
  getInstallmentStatusLabel,
  getPendingSettlementText,
} from "./financeHelpers";

export function normalizeSheetName(
  name = "Hoja"
) {
  return String(name)
    .replace(/[\\/?*[\]:]/g, "")
    .slice(0, 31);
}


function buildSummaryRows(
  entities = [],
  movements = [],
  fromDate,
  toDate
) {
  const totalARS = entities
    .filter(
      (entity) =>
        entity.currency === "ARS"
    )
    .reduce(
      (acc, entity) =>
        acc +
        Number(
          entity.current_balance || 0
        ),
      0
    );

  const totalUSD = entities
    .filter(
      (entity) =>
        entity.currency === "USD"
    )
    .reduce(
      (acc, entity) =>
        acc +
        Number(
          entity.current_balance || 0
        ),
      0
    );

  const totalIncomeARS = movements
    .filter(
      (movement) =>
        movement.status === "posted" &&
        movement.movement_type !== "transfer" &&
        movement.currency === "ARS" &&
        movement.direction === "in"
    )
    .reduce(
      (acc, movement) =>
        acc +
        Number(movement.amount || 0),
      0
    );

  const totalExpenseARS = movements
    .filter(
      (movement) =>
        movement.status === "posted" &&
        movement.movement_type !== "transfer" &&
        movement.currency === "ARS" &&
        movement.direction === "out"
    )
    .reduce(
      (acc, movement) =>
        acc +
        Number(movement.amount || 0),
      0
    );

  const totalIncomeUSD = movements
    .filter(
      (movement) =>
        movement.status === "posted" &&
        movement.movement_type !== "transfer" &&
        movement.currency === "USD" &&
        movement.direction === "in"
    )
    .reduce(
      (acc, movement) =>
        acc +
        Number(movement.amount || 0),
      0
    );

  const totalExpenseUSD = movements
    .filter(
      (movement) =>
        movement.status === "posted" &&
        movement.movement_type !== "transfer" &&
        movement.currency === "USD" &&
        movement.direction === "out"
    )
    .reduce(
      (acc, movement) =>
        acc +
        Number(movement.amount || 0),
      0
    );

  return [
    {
      Concepto: "Desde",
      Valor: fromDate || "-",
    },
    {
      Concepto: "Hasta",
      Valor: toDate || "-",
    },
    {
      Concepto: "Cantidad de entidades",
      Valor: entities.length,
    },
    {
      Concepto: "Cantidad de movimientos",
      Valor: movements.length,
    },
    {
      Concepto: "Saldo total actual ARS",
      Valor: totalARS,
    },
    {
      Concepto: "Saldo total actual USD",
      Valor: totalUSD,
    },
    {
      Concepto: "Ingresos ARS en rango",
      Valor: totalIncomeARS,
    },
    {
      Concepto: "Egresos ARS en rango",
      Valor: totalExpenseARS,
    },
    {
      Concepto: "Ingresos USD en rango",
      Valor: totalIncomeUSD,
    },
    {
      Concepto: "Egresos USD en rango",
      Valor: totalExpenseUSD,
    },
  ];
}

function applyBasicSheetStyles(
  worksheet,
  widths = []
) {
  worksheet["!cols"] = widths.length
    ? widths.map((width) => ({
        wch: width,
      }))
    : [
        { wch: 16 },
        { wch: 20 },
        { wch: 24 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 26 },
        { wch: 18 },
        { wch: 18 },
        { wch: 24 },
        { wch: 20 },
        { wch: 20 },
      ];
}

export function buildFinanceWorkbook({
  entities = [],
  movements = [],
  banks = [],
  checks = [],
  plans = [],
  installments = [],
  currentAccounts = [],
  currentAccountPayments = [],
  suppliers = [],
  supplierExpenses = [],
  supplierPayments = [],
  movementCategories = [],
  cashClosings = [],
  changedClosingIds = [],
  cashFlow = null,
  fromDate,
  toDate,
}) {
  const workbook =
    XLSX.utils.book_new();

  // ==========================
  // RESUMEN
  // ==========================

  const summaryRows =
    buildSummaryRows(
      entities,
      movements,
      fromDate,
      toDate
    );

  const summarySheet =
    XLSX.utils.json_to_sheet(
      summaryRows
    );

  applyBasicSheetStyles(
    summarySheet,
    [28, 18]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    summarySheet,
    "Resumen"
  );

  // ==========================
  // CATEGORÍAS
  // ==========================

  const categoriesRows =
    movementCategories.length
      ? movementCategories.map(
          (category) => ({
            Categoría: category,
          })
        )
      : [
          {
            Categoría:
              "Sin categorías configuradas",
          },
        ];

  const categoriesSheet =
    XLSX.utils.json_to_sheet(
      categoriesRows
    );

  applyBasicSheetStyles(
    categoriesSheet,
    [34]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    categoriesSheet,
    "Categorías"
  );

  // ==========================
  // BANCOS Y CAJAS
  // ==========================

  const entitiesRows = entities.map(
    (entity) => ({
      Nombre: entity.name,
      Tipo: formatEntityType(
        entity.entity_type
      ),

      Banco:
        entity.bank?.name || "-",

      Moneda: entity.currency,

      "Saldo inicial": Number(
        entity.opening_balance || 0
      ),

      "Saldo actual": Number(
        entity.current_balance || 0
      ),

      "Número de cuenta":
        entity.account_number || "",

      CBU: entity.cbu || "",

      Alias: entity.alias || "",

      Notas: entity.notes || "",

      "Creado el":
        entity.created_at
          ? new Date(
              entity.created_at
            ).toLocaleString(
              "es-AR"
            )
          : "",
    })
  );

  const entitiesSheet =
    XLSX.utils.json_to_sheet(
      entitiesRows
    );

  applyBasicSheetStyles(
    entitiesSheet,
    [
      26,
      18,
      22,
      12,
      16,
      16,
      20,
      24,
      18,
      28,
      22,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    entitiesSheet,
    "Bancos y Cajas"
  );

  // ==========================
  // MOVIMIENTOS
  // ==========================

  const allMovementsRows =
    movements.map((movement) => ({
      Fecha:
        movement.movement_date ||
        "",

      "Fecha creación":
        movement.created_at
          ? new Date(
              movement.created_at
            ).toLocaleString(
              "es-AR"
            )
          : "",

      Entidad:
        movement.entity?.name ||
        "-",

      "Tipo entidad":
        movement.entity
          ?.entity_type
          ? formatEntityType(
              movement.entity
                .entity_type
            )
          : "-",

      Banco:
        movement.entity?.bank
          ?.name || "-",

      Dirección:
        formatMovementDirection(
          movement.direction
        ),

      "Tipo movimiento":
        movement.movement_type ||
        "",

      "Tipo de gasto":
        movement.direction === "out"
          ? getExpenseKindLabel(
              movement.expense_kind
            )
          : "",

      "Destino del gasto":
        movement.direction === "out"
          ? getExpenseScopeLabel(
              movement.expense_scope
            )
          : "",

      Estado:
        movement.status || "",

      "Estado cobro/pago":
        getPendingSettlementText(
          movement
        ),

      "Fecha compromiso":
        movement.due_date || "",

      "Fecha real":
        movement.settled_at || "",

      "Impacta saldo":
        movement.affects_balance
          ? "Sí"
          : "No",

      Concepto:
        movement.concept || "",

      Categoría:
        movement.category || "",

      Importe: Number(
        movement.amount || 0
      ),

      Moneda:
        movement.currency || "",

      Cliente:
        movement.customer
          ?.full_name || "",

      Contraparte:
        movement.counterpart_name ||
        "",

      "Tipo contraparte":
        movement.counterpart_type ||
        "",

      Referencia:
        movement.reference || "",

      "Módulo origen":
        movement.source_module ||
        "",

      "Tabla origen":
        movement.source_table ||
        "",

      "ID origen":
        movement.source_id || "",

      "Usuario creador":
        movement.created_by_name ||
        "",

      "Par transferencia":
        movement.transfer_pair_id ||
        "",
    }));

  const allMovementsSheet =
    XLSX.utils.json_to_sheet(
      allMovementsRows
    );

  applyBasicSheetStyles(
    allMovementsSheet,
    [
      14,
      22,
      24,
      18,
      20,
      12,
      16,
      14,
      20,
      20,
      14,
      18,
      16,
      16,
      10,
      30,
      20,
      14,
      12,
      24,
      24,
      18,
      18,
      18,
      20,
      22,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    allMovementsSheet,
    "Movimientos"
  );

  // ==========================
  // MOVIMIENTOS DE CAJAS
  // ==========================

  const cashRows = movements
    .filter(
      (movement) =>
        movement.entity
          ?.entity_type ===
        "cash_box"
    )
    .map((movement) => ({
      Fecha:
        movement.movement_date ||
        "",

      "Fecha creación":
        movement.created_at
          ? new Date(
              movement.created_at
            ).toLocaleString(
              "es-AR"
            )
          : "",

      Entidad:
        movement.entity?.name ||
        "-",

      Dirección:
        formatMovementDirection(
          movement.direction
        ),

      "Tipo movimiento":
        movement.movement_type ||
        "",

      "Tipo de gasto":
        movement.direction === "out"
          ? getExpenseKindLabel(
              movement.expense_kind
            )
          : "",

      "Destino del gasto":
        movement.direction === "out"
          ? getExpenseScopeLabel(
              movement.expense_scope
            )
          : "",

      Estado:
        movement.status || "",

      Concepto:
        movement.concept || "",

      Categoría:
        movement.category || "",

      Importe: Number(
        movement.amount || 0
      ),

      Moneda:
        movement.currency || "",

      Cliente:
        movement.customer
          ?.full_name || "",

      Contraparte:
        movement.counterpart_name ||
        "",

      Referencia:
        movement.reference || "",

      "Módulo origen":
        movement.source_module ||
        "",

      "Usuario creador":
        movement.created_by_name ||
        "",
    }));

  const cashSheet =
    XLSX.utils.json_to_sheet(
      cashRows
    );

  applyBasicSheetStyles(
    cashSheet,
    [
      14,
      22,
      24,
      12,
      16,
      14,
      20,
      20,
      30,
      20,
      14,
      10,
      24,
      24,
      18,
      18,
      20,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    cashSheet,
    "Movimientos Cajas"
  );

  // ==========================
  // CHEQUES
  // ==========================

  const checkNumberById = new Map(checks.map((c) => [c.id, c.number]));
  const checksRows = checks.map(
    (check) => ({
      Número:
        check.number || "",

      Tipo:
        check.check_type ===
        "own"
          ? "Cheque propio"
          : "Cheque tercero",

      Estado:
        getCheckStatusLabel(
          check.status
        ),

      Banco:
        check.bank?.name || "-",

      "Cuenta asociada":
        check.entity?.name || "-",

      Importe: Number(
        check.amount || 0
      ),

      Moneda:
        check.currency || "",

      Librador:
        check.issuer_name || "",

      Documento:
        check.issuer_document || "",

      Beneficiario:
        check.holder_name || "",

      "Fecha emisión":
        check.issue_date || "",

      "Fecha ingreso":
        check.received_date || "",

      "Fecha vencimiento":
        check.due_date || "",

      "Fecha depósito":
        check.deposit_date || "",

      "Fecha pago/cobro":
        check.payment_date || "",

      "Entregado a proveedor":
        check.delivered_to || "",

      "Fecha entrega proveedor":
        check.delivered_at || "",

      Concepto:
        check.concept || "",

      Notas:
        check.notes || "",

      "Movimiento vinculado":
        check.linked_movement_id ||
        "",

      "Creado el":
        check.created_at
          ? new Date(
              check.created_at
            ).toLocaleString(
              "es-AR"
            )
          : "",

      "Físico o eCheq":
        check.format === "echeq"
          ? "eCheq"
          : check.format === "physical"
            ? "Físico"
            : "",

      "Fecha de rechazo":
        check.rejection_date || "",

      "Motivo del rechazo":
        check.rejection_reason || "",

      "Reemplaza al cheque N°":
        check.replaces_check_id
          ? checkNumberById.get(
              check.replaces_check_id
            ) || "(otro cheque)"
          : "",
    })
  );

  const checksSheet =
    XLSX.utils.json_to_sheet(
      checksRows
    );

  applyBasicSheetStyles(
    checksSheet,
    [
      18,
      18,
      16,
      22,
      24,
      16,
      12,
      24,
      18,
      24,
      16,
      16,
      16,
      16,
      16,
      28,
      28,
      22,
      22,
      14,
      16,
      32,
      22,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    checksSheet,
    "Cheques"
  );

  // ==========================
  // UNA HOJA POR BANCO
  // ==========================

  for (const bank of banks) {
    const bankRows = movements
      .filter(
        (movement) =>
          movement.entity?.bank
            ?.id === bank.id
      )
      .map((movement) => ({
        Fecha:
          movement.movement_date ||
          "",

        Cuenta:
          movement.entity?.name ||
          "-",

        Dirección:
          formatMovementDirection(
            movement.direction
          ),

        Concepto:
          movement.concept || "",

        Categoría:
          movement.category || "",

        Importe: Number(
          movement.amount || 0
        ),

        Moneda:
          movement.currency || "",

        Estado:
          movement.status || "",

        Referencia:
          movement.reference || "",
      }));

    const bankSheet =
      XLSX.utils.json_to_sheet(
        bankRows.length
          ? bankRows
          : [
              {
                Información:
                  "Sin movimientos",
              },
            ]
      );

    applyBasicSheetStyles(
      bankSheet,
      [
        14,
        24,
        14,
        34,
        20,
        18,
        12,
        16,
        24,
      ]
    );

    XLSX.utils.book_append_sheet(
      workbook,
      bankSheet,
      normalizeSheetName(
        bank.name || "Banco"
      )
    );
  }

  // ==========================
  // PLANES DE PAGO
  // ==========================

  const planRows = plans.map(
    (plan) => {
      const planInstallments =
        installments.filter(
          (installment) =>
            installment.plan_id ===
            plan.id
        );

      const paidInstallments =
        planInstallments.filter(
          (installment) =>
            installment.status ===
            "paid"
        );

      const pendingInstallments =
        planInstallments.filter(
          (installment) =>
            installment.status !==
            "paid"
        );

      return {
        Cliente:
          plan.customer?.full_name ||
          "-",

        Plan:
          plan.plan_name || "",

        Tipo:
          plan.plan_type ||
          "installments",

        Estado:
          plan.status || "",

        "Monto financiado":
          Number(
            plan.financed_amount ||
              0
          ),

        Interés:
          Number(
            plan.interest_percent ||
              0
          ),

        "Monto total":
          Number(
            plan.total_amount || 0
          ),

        "Monto cuota":
          Number(
            plan.installment_amount ||
              0
          ),

        "Cantidad cuotas":
          Number(
            plan.installments_count ||
              0
          ),

        "Cuotas pagadas":
          paidInstallments.length,

        "Cuotas pendientes":
          pendingInstallments.length,

        // En planes de cuotas el saldo del plan quedó viejo (OPS-14): se suma lo que falta de cada cuota
        "Monto pagado":
          plan.plan_type !== "deliveries" && planInstallments.length > 0
            ? planInstallments.reduce((sum, i) => sum + Number(i.paid_amount || 0), 0)
            : Number(
                plan.paid_amount || 0
              ),

        "Saldo":
          plan.plan_type !== "deliveries" && planInstallments.length > 0
            ? planInstallments
                .filter((i) => i.status !== "cancelled")
                .reduce((sum, i) => sum + Math.max(Number(i.total_amount || 0) - Number(i.paid_amount || 0), 0), 0)
            : Number(
                plan.balance_amount || 0
              ),

        "Primer vencimiento":
          plan.first_due_date || "",

        "Próximo vencimiento":
          plan.next_due_date || "",

        Frecuencia:
          plan.frequency || "",

        Notas:
          plan.notes || "",

        "Venta relacionada":
          plan.related_sale_id || "",

        "Vehículo relacionado":
          plan.vehicle_id || "",

        "Creado el":
          plan.created_at
            ? new Date(
                plan.created_at
              ).toLocaleString(
                "es-AR"
              )
            : "",
      };
    }
  );

  const plansSheet =
    XLSX.utils.json_to_sheet(
      planRows.length
        ? planRows
        : [
            {
              Información:
                "No hay planes de pago",
            },
          ]
    );

  applyBasicSheetStyles(
    plansSheet,
    [
      28,
      26,
      18,
      16,
      18,
      14,
      18,
      18,
      16,
      16,
      16,
      18,
      18,
      18,
      18,
      16,
      30,
      24,
      24,
      22,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    plansSheet,
    "Planes de pago"
  );

  // ==========================
  // CUOTAS
  // ==========================

  const installmentRows =
    installments.map(
      (installment) => ({
        Plan:
          installment.plan
            ?.plan_name || "",

        "Número cuota":
          installment.installment_number,

        "Fecha vencimiento":
          installment.due_date || "",

        "Monto capital":
          Number(
            installment.principal_amount ||
              0
          ),

        Interés:
          Number(
            installment.interest_amount ||
              0
          ),

        "Monto total":
          Number(
            installment.total_amount ||
              0
          ),

        Estado:
          getInstallmentStatusLabel(
            installment.status
          ),

        "Fecha pago":
          installment.paid_date || "",

        "Monto personalizado":
          installment.custom_amount
            ? "Sí"
            : "No",

        Notas:
          installment.notes || "",
      })
    );

  const installmentsSheet =
    XLSX.utils.json_to_sheet(
      installmentRows.length
        ? installmentRows
        : [
            {
              Información:
                "No hay cuotas",
            },
          ]
    );

  applyBasicSheetStyles(
    installmentsSheet,
    [
      28,
      14,
      18,
      18,
      18,
      18,
      16,
      18,
      18,
      30,
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    installmentsSheet,
    "Cuotas"
  );

  // ==========================
  // CUENTAS CORRIENTES
  // ==========================

  const paymentsByAccount = new Map();

  currentAccountPayments.forEach(
    (payment) => {
      if (
        !paymentsByAccount.has(
          payment.current_account_id
        )
      ) {
        paymentsByAccount.set(
          payment.current_account_id,
          []
        );
      }

      paymentsByAccount
        .get(payment.current_account_id)
        .push(payment);
    }
  );


  const currentAccountsRows =
    currentAccounts.flatMap(
      (account) => {
        const accountPayments =
          paymentsByAccount.get(
            account.id
          ) || [];

        const snapshot =
          account.initial_payment_snapshot ||
          {};

        const accountChecks =
          Array.isArray(
            snapshot.cheques
          )
            ? snapshot.cheques
            : [];


        const baseRow = {
          Cliente:
            account.customer
              ?.full_name || "-",

          Teléfono:
            account.customer?.phone ||
            "",

          Vehículo:
            account.vehicle
              ? `${
                  account.vehicle.brand ||
                  ""
                } ${
                  account.vehicle.model ||
                  ""
                }`.trim()
              : "",

          Patente:
            account.vehicle?.plate ||
            account.plate ||
            "",

          Estado:
            account.status === "paid"
              ? "Pagada"
              : account.status === "open"
                ? "Abierta"
                : account.status || "",

          "Monto venta":
            Number(
              account.sale_amount || 0
            ),

          "Entrega inicial":
            Number(
              account.initial_payment ||
              0
            ),

          "Saldo inicial":
            Number(
              account.initial_balance ||
              0
            ),

          "Total pagado":
            Number(
              account.paid_amount ||
              account.delivered_amount ||
              0
            ),

          "Saldo actual":
            Number(
              account.balance_amount ||
              0
            ),

          "Efectivo inicial":
            Number(
              snapshot.efectivo
                ?.amount || 0
            ),

          "Transferencia inicial":
            Number(
              snapshot.transferencia
                ?.amount || 0
            ),

          "Dólares recibidos":
            Number(
              snapshot.dolares
                ?.amount_usd || 0
            ),

          "Cotización dólar":
            Number(
              snapshot.dolares
                ?.exchange_rate || 0
            ),

          "Dólares aplicados ARS":
            Number(
              snapshot.dolares
                ?.applied_amount_ars ||
                0
            ),

          "Cantidad cheques iniciales":
            accountChecks.length,

          "Total cheques iniciales":
            accountChecks.reduce(
              (total, check) =>
                total +
                Number(
                  check.amount || 0
                ),
              0
            ),

          "Detalle cheques iniciales":
            accountChecks
              .map(
                (check) =>
                  `Nº ${
                    check.number || "-"
                  } · ${Number(
                    check.amount || 0
                  )} · vence ${
                    check.due_date || "-"
                  }`
              )
              .join(" | "),

          Permuta:
            snapshot.permuta
              ? `${
                  snapshot.permuta
                    .marca || ""
                } ${
                  snapshot.permuta
                    .modelo || ""
                }`.trim()
              : "",

          "Valor permuta":
            Number(
              snapshot.permuta
                ?.valor || 0
            ),

          "ID venta":
            account.sale_id || "",

          "Creada el":
            account.created_at
              ? new Date(
                  account.created_at
                ).toLocaleString(
                  "es-AR"
                )
              : "",
        };


        // Si todavía no hubo pagos posteriores.
        if (!accountPayments.length) {
          return [
            {
              ...baseRow,

              "Fecha entrega": "",

              "Monto entrega": "",

              "Cuenta / cheque": "",

              "Método entrega": "",

              "Cheque número": "",

              "Cheque banco": "",

              "Cheque vencimiento": "",

              "Cheque estado": "",

              "Cheque librador": "",

              "Nota entrega": "",
            },
          ];
        }


        // Una fila por cada entrega posterior.
        return accountPayments.map(
          (payment) => {
            let paymentOrigin = "-";

            if (payment.check) {
              paymentOrigin =
                `Cheque ${
                  payment.check.number ||
                  "-"
                }${
                  payment.check.bank
                    ?.name
                    ? ` · ${
                        payment.check.bank
                          .name
                      }`
                    : ""
                }`;
            } else if (
              payment.entity?.name
            ) {
              paymentOrigin =
                payment.entity.name;
            }


            let paymentMethod =
              payment.payment_method ||
              "";

            if (
              payment.payment_method ===
              "third_party_check"
            ) {
              paymentMethod =
                "Cheque";
            }

            if (
              payment.payment_method ===
              "cash"
            ) {
              paymentMethod =
                "Efectivo";
            }

            if (
              payment.payment_method ===
              "transfer"
            ) {
              paymentMethod =
                "Transferencia";
            }

            if (
              payment.payment_method ===
              "other"
            ) {
              paymentMethod =
                "Otro";
            }


            return {
              ...baseRow,

              "Fecha entrega":
                payment.payment_date ||
                "",

              "Monto entrega":
                Number(
                  payment.amount || 0
                ),

              "Cuenta / cheque":
                paymentOrigin,

              "Método entrega":
                paymentMethod,

              "Cheque número":
                payment.check?.number ||
                "",

              "Cheque banco":
                payment.check?.bank
                  ?.name || "",

              "Cheque vencimiento":
                payment.check?.due_date ||
                "",

              "Cheque estado":
                payment.check
                  ? getCheckStatusLabel(
                      payment.check.status
                    )
                  : "",

              "Cheque librador":
                payment.check
                  ?.issuer_name || "",

              "Nota entrega":
                payment.notes || "",
            };
          }
        );
      }
    );


  const currentAccountsSheet =
    XLSX.utils.json_to_sheet(
      currentAccountsRows.length
        ? currentAccountsRows
        : [
            {
              Información:
                "No hay cuentas corrientes",
            },
          ]
    );


  applyBasicSheetStyles(
    currentAccountsSheet,
    [
      26, // Cliente
      18, // Teléfono
      28, // Vehículo
      14, // Patente
      14, // Estado

      18, // Monto venta
      18, // Entrega inicial
      18, // Saldo inicial
      18, // Total pagado
      18, // Saldo actual

      18, // Efectivo inicial
      18, // Transferencia inicial
      16, // Dólares recibidos
      16, // Cotización dólar
      18, // Dólares aplicados ARS

      18, // Cantidad cheques iniciales
      18, // Total cheques iniciales
      42, // Detalle cheques iniciales

      28, // Permuta
      16, // Valor permuta

      24, // ID venta
      22, // Creada el

      18, // Fecha entrega
      18, // Monto entrega

      28, // Cuenta / cheque
      20, // Método entrega

      18, // Cheque número
      24, // Cheque banco
      18, // Cheque vencimiento
      18, // Cheque estado
      24, // Cheque librador

      32, // Nota entrega
    ]
  );


  XLSX.utils.book_append_sheet(
    workbook,
    currentAccountsSheet,
    "Cuentas corrientes"
  );

  // ==========================
  // PROVEEDORES
  // ==========================

  const supplierById = new Map(
    suppliers.map((supplier) => [
      supplier.id,
      supplier,
    ])
  );

  const supplierExpenseById = new Map(
    supplierExpenses.map((expense) => [
      expense.id,
      expense,
    ])
  );

  const supplierRows = [];

  // ==========================
  // FILAS DE PROVEEDORES
  // ==========================

  suppliers.forEach((supplier) => {
    const supplierDebt = supplierExpenses
      .filter(
        (expense) =>
          expense.supplier_id ===
          supplier.id
      )
      .reduce(
        (total, expense) =>
          total +
          Number(
            expense.balance_amount || 0
          ),
        0
      );

    supplierRows.push({
      Registro: "Proveedor",

      Proveedor:
        supplier.name || "",

      CUIT:
        supplier.tax_id || "",

      Contacto:
        supplier.contact_name || "",

      Teléfono:
        supplier.phone || "",

      Email:
        supplier.email || "",

      Dirección:
        supplier.address || "",

      Estado:
        supplier.status === "active"
          ? "Activo"
          : "Inactivo",

      Concepto: "",

      "Fecha gasto": "",

      Vencimiento: "",

      "Monto original": "",

      "Monto pagado": "",

      "Saldo gasto": "",

      "Saldo proveedor":
        supplierDebt,

      "Fecha pago": "",

      "Cuenta / cheque": "",

      "Método pago": "",

      Moneda: "",

      Notas:
        supplier.notes || "",
    });
  });


  // ==========================
  // FILAS DE GASTOS / DEUDAS
  // ==========================

  supplierExpenses.forEach((expense) => {
    const supplier =
      expense.supplier ||
      supplierById.get(
        expense.supplier_id
      );

    supplierRows.push({
      Registro:
        "Gasto / deuda",

      Proveedor:
        supplier?.name || "-",

      CUIT:
        supplier?.tax_id || "",

      Contacto: "",

      Teléfono: "",

      Email: "",

      Dirección: "",

      Estado:
        expense.status === "paid"
          ? "Pagado"
          : expense.status === "partial"
            ? "Pago parcial"
            : "Pendiente",

      Concepto:
        expense.description || "",

      "Fecha gasto":
        expense.issue_date || "",

      Vencimiento:
        expense.due_date || "",

      "Monto original":
        Number(
          expense.amount || 0
        ),

      "Monto pagado":
        Number(
          expense.paid_amount || 0
        ),

      "Saldo gasto":
        Number(
          expense.balance_amount || 0
        ),

      "Saldo proveedor": "",

      "Fecha pago": "",

      "Cuenta / cheque": "",

      "Método pago": "",

      Moneda:
        expense.currency || "",

      Notas:
        expense.notes || "",
    });
  });


  // ==========================
  // FILAS DE PAGOS
  // ==========================

  supplierPayments.forEach((payment) => {
    const supplier =
      payment.supplier ||
      supplierById.get(
        payment.supplier_id
      );

    const expense =
      payment.expense ||
      supplierExpenseById.get(
        payment.expense_id
      );

    // Determinamos el origen real del pago:
    // caja/cuenta o cheque.
    let paymentOrigin = "-";

    if (payment.check) {
      const checkNumber =
        payment.check.number || "-";

      const bankName =
        payment.check.bank?.name || "";

      paymentOrigin =
        `Cheque ${checkNumber}${
          bankName
            ? ` · ${bankName}`
            : ""
        }`;
    } else if (payment.entity?.name) {
      paymentOrigin =
        payment.entity.name;
    }

    // Nombre amigable del método.
    let paymentMethod =
      payment.payment_method || "";

    if (
      payment.payment_method ===
      "third_party_check"
    ) {
      paymentMethod =
        "Cheque de tercero";
    }

    if (
      payment.payment_method ===
      "own_check"
    ) {
      paymentMethod =
        "Cheque propio";
    }

    if (
      payment.payment_method ===
      "transfer"
    ) {
      paymentMethod =
        "Transferencia";
    }

    if (
      payment.payment_method ===
      "cash"
    ) {
      paymentMethod =
        "Efectivo";
    }

    if (
      payment.payment_method ===
      "other"
    ) {
      paymentMethod =
        "Otro";
    }

    supplierRows.push({
      Registro:
        "Pago",

      Proveedor:
        supplier?.name || "-",

      CUIT:
        supplier?.tax_id || "",

      Contacto: "",

      Teléfono: "",

      Email: "",

      Dirección: "",

      Estado:
        "Pagado",

      Concepto:
        expense?.description ||
        "Pago a proveedor",

      "Fecha gasto":
        expense?.issue_date || "",

      Vencimiento:
        expense?.due_date || "",

      "Monto original": "",

      "Monto pagado":
        Number(
          payment.amount || 0
        ),

      "Saldo gasto": "",

      "Saldo proveedor": "",

      "Fecha pago":
        payment.payment_date || "",

      "Cuenta / cheque":
        paymentOrigin,

      "Método pago":
        paymentMethod,

      Moneda:
        payment.currency || "",

      Notas:
        payment.notes || "",
    });
  });


  // ==========================
  // CREAR HOJA PROVEEDORES
  // ==========================

  const suppliersSheet =
    XLSX.utils.json_to_sheet(
      supplierRows.length
        ? supplierRows
        : [
            {
              Información:
                "No hay proveedores registrados",
            },
          ]
    );

  applyBasicSheetStyles(
    suppliersSheet,
    [
      16, // Registro
      28, // Proveedor
      18, // CUIT
      22, // Contacto
      18, // Teléfono
      26, // Email
      28, // Dirección
      16, // Estado
      34, // Concepto
      16, // Fecha gasto
      16, // Vencimiento
      18, // Monto original
      18, // Monto pagado
      18, // Saldo gasto
      18, // Saldo proveedor
      16, // Fecha pago
      30, // Cuenta / cheque
      20, // Método pago
      12, // Moneda
      34, // Notas
    ]
  );

  XLSX.utils.book_append_sheet(
    workbook,
    suppliersSheet,
    "Proveedores"
  );

  // ==========================
  // CIERRES DE CAJA
  // ==========================

  const changedIds = new Set(changedClosingIds);
  const closingStatus = { open: "Abierto", closed: "Cerrado", annulled: "Anulado" };
  const optionalNumber = (value) => (value === null || value === undefined ? "" : Number(value));

  const closingRows = cashClosings.map((closing) => ({
    Caja: closing.entity?.name || "-",
    Desde: closing.period_from || "",
    Hasta: closing.period_to || "",
    Estado: closingStatus[closing.status] || closing.status,
    Moneda: closing.currency || "",
    "Al empezar": optionalNumber(closing.start_balance),
    Entró: optionalNumber(closing.total_in),
    Salió: optionalNumber(closing.total_out),
    "Debía haber": optionalNumber(closing.expected_balance),
    Contado: optionalNumber(closing.counted_balance),
    Diferencia: optionalNumber(closing.difference),
    "Saldo corregido": closing.adjusted ? "Sí" : "No",
    "Cambió después": changedIds.has(closing.id) ? "Sí" : "No",
    Motivo: closing.difference_reason || "",
    "Abrió": closing.opened_by_name || "",
    "Cerró": closing.closed_by_name || "",
    "Anuló": closing.annulled_by_name || "",
    "Motivo de anulación": closing.annul_reason || "",
    Nota: closing.notes || "",
  }));

  const closingsSheet = XLSX.utils.json_to_sheet(
    closingRows.length ? closingRows : [{ Información: "No hay cierres de caja en el rango" }]
  );
  applyBasicSheetStyles(closingsSheet, [26, 12, 12, 10, 8, 16, 16, 16, 16, 16, 14, 14, 14, 34, 20, 20, 20, 30, 30]);
  XLSX.utils.book_append_sheet(workbook, closingsSheet, "Cierres de caja");

  // ==========================
  // FLUJO DE FONDOS (próximos 90 días, según lo cargado; pesos y dólares nunca se suman)
  // ==========================

  if (cashFlow?.currencies) {
    const names = { ARS: "Pesos", USD: "Dólares" };
    const certaintyNames = { confirmado: "Con fecha", vencido: "Vencido", sin_fecha: "Sin fecha", estimado: "Estimado" };
    const sourceNames = {
      cuota: "Cuota de plan de pago",
      cheque_tercero: "Cheque de tercero",
      cheque_propio: "Cheque propio",
      proveedor: "Deuda con proveedor",
      credito_empresa: "Cuota de crédito de la empresa",
      movimiento_pendiente: "Movimiento pendiente",
      movimiento_futuro: "Movimiento con fecha futura",
      cuenta_corriente: "Cuenta corriente de cliente",
      comision: "Comisión de venta sin pagar",
      gasto_fijo: "Gasto o ingreso fijo",
    };
    const flowRows = [];
    Object.entries(cashFlow.currencies).forEach(([currency, info]) => {
      (info.line || []).forEach((row) => {
        flowRows.push({
          Moneda: names[currency] || currency,
          Día: row.date,
          Entra: Number(row.in || 0),
          Sale: Number(row.out || 0),
          "Plata al cierre del día": Number(row.balance),
        });
      });
    });
    const flowSheet = XLSX.utils.json_to_sheet(flowRows.length ? flowRows : [{ Información: "No hay datos de flujo de fondos" }]);
    applyBasicSheetStyles(flowSheet, [12, 12, 16, 16, 22]);
    XLSX.utils.book_append_sheet(workbook, flowSheet, "Flujo de fondos");

    const detailRows = (cashFlow.items || []).map((item) => ({
      Moneda: names[item.currency] || item.currency,
      "Día en el flujo": item.line_date || "",
      Vencimiento: item.due_date || "",
      Sentido: item.direction === "in" ? "Entra" : "Sale",
      Importe: Number(item.amount),
      Origen: sourceNames[item.source] || item.source,
      Detalle: item.label || "",
      Estado: certaintyNames[item.certainty] || item.certainty,
      Tipo: item.scope === "personal" ? "Personal" : "Agencia",
    }));
    const detailSheet = XLSX.utils.json_to_sheet(detailRows.length ? detailRows : [{ Información: "No hay importes pendientes" }]);
    applyBasicSheetStyles(detailSheet, [12, 14, 14, 10, 16, 30, 36, 12, 10]);
    XLSX.utils.book_append_sheet(workbook, detailSheet, "Flujo - detalle");
  }


  return workbook;
}

export function downloadFinanceWorkbook(
  workbook,
  dealershipId,
  fromDate,
  toDate
) {
  const safeFrom =
    fromDate || "sin-desde";

  const safeTo =
    toDate || "sin-hasta";

  XLSX.writeFileXLSX(
    workbook,
    `finanzas_${dealershipId}_${safeFrom}_a_${safeTo}.xlsx`,
    {
      compression: true,
    }
  );
}

