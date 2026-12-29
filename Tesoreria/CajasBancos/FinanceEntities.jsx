import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Landmark,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";

import {
  EMPTY_BANK,
  EMPTY_ENTITY,
  money,
} from "../financeHelpers";

function currencyLabel(currency) {
  return currency === "ARS"
    ? "Pesos"
    : currency === "USD"
      ? "Dólares"
      : currency || "-";
}

function SectionTitle({
  icon: Icon,
  title,
  description,
}) {
  return (
    <div className="fin-sectionTitle">
      <div className="fin-sectionIcon">
        <Icon size={18} />
      </div>

      <div>
        <h3>{title}</h3>
        {description && (
          <p>{description}</p>
        )}
      </div>
    </div>
  );
}

const BANK_SELECT = `
  id,
  dealership_id,
  name,
  short_name,
  created_at
`;

const ENTITY_SELECT = `
  id,
  dealership_id,
  entity_type,
  bank_id,
  name,
  currency,
  account_number,
  cbu,
  alias,
  opening_balance,
  current_balance,
  notes,
  created_at,
  updated_at,
  bank:finance_banks(
    id,
    name,
    short_name
  )
`;

export default function FinanceEntities() {
  const { dealershipId } =
    useDealership();

  const [banks, setBanks] =
    useState([]);

  const [entities, setEntities] =
    useState([]);

  const [bankForm, setBankForm] =
    useState(EMPTY_BANK);

  const [entityForm, setEntityForm] =
    useState(EMPTY_ENTITY);

  const [isLoading, setIsLoading] =
    useState(false);

  const [isCreatingBank, setIsCreatingBank] =
    useState(false);

  const [
    isCreatingEntity,
    setIsCreatingEntity,
  ] = useState(false);

  const loadBanksAndEntities =
    async () => {
      if (!dealershipId) return;

      try {
        setIsLoading(true);

        const [
          banksRes,
          entitiesRes,
        ] = await Promise.all([
          supabase
            .from("finance_banks")
            .select(BANK_SELECT)
            .eq(
              "dealership_id",
              dealershipId
            )
            .order("name", {
              ascending: true,
            }),

          supabase
            .from("finance_entities")
            .select(ENTITY_SELECT)
            .eq(
              "dealership_id",
              dealershipId
            )
            .order("created_at", {
              ascending: false,
            }),
        ]);

        if (banksRes.error) {
          throw banksRes.error;
        }

        if (entitiesRes.error) {
          throw entitiesRes.error;
        }

        setBanks(
          banksRes.data || []
        );

        setEntities(
          entitiesRes.data || []
        );
      } catch (error) {
        console.error(
          "Error cargando bancos y cajas:",
          error
        );

        toast.error(
          error.message ||
            "No se pudieron cargar los bancos, cuentas y cajas"
        );
      } finally {
        setIsLoading(false);
      }
    };

  useEffect(() => {
    if (!dealershipId) return;

    setBanks([]);
    setEntities([]);

    setBankForm(EMPTY_BANK);
    setEntityForm(EMPTY_ENTITY);

    loadBanksAndEntities();
  }, [dealershipId]);

  const createBank =
    async (event) => {
      event.preventDefault();

      if (
        !bankForm.name.trim()
      ) {
        toast.warning(
          "Ingresá el nombre del banco"
        );

        return;
      }

      try {
        setIsCreatingBank(true);

        const { data, error } =
          await supabase
            .from("finance_banks")
            .insert({
              dealership_id:
                dealershipId,

              name:
                bankForm.name.trim(),

              short_name:
                bankForm.short_name?.trim() ||
                null,
            })
            .select(BANK_SELECT)
            .single();

        if (error) throw error;

        setBankForm(
          EMPTY_BANK
        );

        setBanks((prev) =>
          [...prev, data].sort(
            (a, b) =>
              a.name.localeCompare(
                b.name,
                "es",
                {
                  sensitivity:
                    "base",
                }
              )
          )
        );

        toast.success(
          "Banco creado"
        );
      } catch (error) {
        console.error(
          "Error creando banco:",
          error
        );

        toast.error(
          error.message ||
            "Error creando banco"
        );
      } finally {
        setIsCreatingBank(
          false
        );
      }
    };

  const createEntity =
    async (event) => {
      event.preventDefault();

      if (
        !entityForm.name.trim()
      ) {
        toast.warning(
          "Ingresá el nombre de la caja o cuenta"
        );

        return;
      }

      if (
        entityForm.entity_type ===
          "bank_account" &&
        !entityForm.bank_id
      ) {
        toast.warning(
          "Seleccioná el banco asociado a la cuenta"
        );

        return;
      }

      const openingBalance =
        Number(
          entityForm.opening_balance ||
            0
        );

      if (
        !Number.isFinite(
          openingBalance
        )
      ) {
        toast.warning(
          "Ingresá un saldo inicial válido"
        );

        return;
      }

      try {
        setIsCreatingEntity(
          true
        );

        const { data, error } =
          await supabase
            .from(
              "finance_entities"
            )
            .insert({
              dealership_id:
                dealershipId,

              entity_type:
                entityForm.entity_type,

              bank_id:
                entityForm.entity_type ===
                  "bank_account" &&
                entityForm.bank_id
                  ? entityForm.bank_id
                  : null,

              name:
                entityForm.name.trim(),

              currency:
                entityForm.currency,

              account_number:
                entityForm.account_number?.trim() ||
                null,

              cbu:
                entityForm.cbu?.trim() ||
                null,

              alias:
                entityForm.alias?.trim() ||
                null,

              opening_balance:
                openingBalance,

              current_balance:
                openingBalance,

              notes:
                entityForm.notes?.trim() ||
                null,
            })
            .select(ENTITY_SELECT)
            .single();

        if (error) throw error;

        setEntityForm(
          EMPTY_ENTITY
        );

        setEntities((prev) => [
          data,
          ...prev,
        ]);

        toast.success(
          data.entity_type ===
          "cash_box"
            ? "Caja creada"
            : "Cuenta bancaria creada"
        );
      } catch (error) {
        console.error(
          "Error creando entidad:",
          error
        );

        toast.error(
          error.message ||
            "Error creando entidad financiera"
        );
      } finally {
        setIsCreatingEntity(
          false
        );
      }
    };

  const deleteEntity =
    (entity) => {
      toast(
        "¿Eliminar esta entidad?",
        {
          description: `Se eliminará "${entity.name}" y sus movimientos asociados.`,

          action: {
            label: "Eliminar",

            onClick: async () => {
              try {
                const { error } =
                  await supabase
                    .from(
                      "finance_entities"
                    )
                    .delete()
                    .eq(
                      "id",
                      entity.id
                    )
                    .eq(
                      "dealership_id",
                      dealershipId
                    );

                if (error) {
                  throw error;
                }

                setEntities(
                  (prev) =>
                    prev.filter(
                      (item) =>
                        item.id !==
                        entity.id
                    )
                );

                toast.success(
                  entity.entity_type ===
                  "cash_box"
                    ? "Caja eliminada"
                    : "Cuenta eliminada"
                );
              } catch (error) {
                console.error(
                  "Error eliminando entidad:",
                  error
                );

                toast.error(
                  error.message ||
                    "Error eliminando entidad"
                );
              }
            },
          },

          cancel: {
            label: "Cancelar",
          },
        }
      );
    };

  const bankHasRelations =
    async (bankId) => {
      // No necesitamos descargar todos los cheques sólo para
      // saber si un banco puede eliminarse. Consultamos
      // únicamente si existe al menos una relación.
      const [
        entityCheck,
        checkCheck,
      ] = await Promise.all([
        supabase
          .from("finance_entities")
          .select("id")
          .eq(
            "dealership_id",
            dealershipId
          )
          .eq(
            "bank_id",
            bankId
          )
          .limit(1),

        supabase
          .from("finance_checks")
          .select("id")
          .eq(
            "dealership_id",
            dealershipId
          )
          .eq(
            "bank_id",
            bankId
          )
          .limit(1),
      ]);

      if (entityCheck.error) {
        throw entityCheck.error;
      }

      if (checkCheck.error) {
        throw checkCheck.error;
      }

      return (
        (entityCheck.data || [])
          .length > 0 ||
        (checkCheck.data || [])
          .length > 0
      );
    };

  const deleteBank =
    (bank) => {
      toast("¿Eliminar banco?", {
        description: `Se eliminará "${bank.name}".`,

        action: {
          label: "Eliminar",

          onClick: async () => {
            try {
              const hasRelations =
                await bankHasRelations(
                  bank.id
                );

              if (hasRelations) {
                toast.error(
                  "No podés eliminar este banco porque tiene cuentas o cheques asociados"
                );

                return;
              }

              const { error } =
                await supabase
                  .from(
                    "finance_banks"
                  )
                  .delete()
                  .eq(
                    "id",
                    bank.id
                  )
                  .eq(
                    "dealership_id",
                    dealershipId
                  );

              if (error) {
                throw error;
              }

              setBanks((prev) =>
                prev.filter(
                  (item) =>
                    item.id !==
                    bank.id
                )
              );

              toast.success(
                "Banco eliminado"
              );
            } catch (error) {
              console.error(
                "Error eliminando banco:",
                error
              );

              toast.error(
                error.message ||
                  "Error eliminando banco"
              );
            }
          },
        },

        cancel: {
          label: "Cancelar",
        },
      });
    };

  const balanceSummary =
    useMemo(() => {
      return entities.reduce(
        (summary, entity) => {
          const currency =
            entity.currency ===
            "USD"
              ? "USD"
              : "ARS";

          summary[currency] +=
            Number(
              entity.current_balance ||
                0
            );

          return summary;
        },
        {
          ARS: 0,
          USD: 0,
        }
      );
    }, [entities]);

  const bankAccountsCount =
    useMemo(
      () =>
        entities.filter(
          (entity) =>
            entity.entity_type ===
            "bank_account"
        ).length,
      [entities]
    );

  const cashBoxesCount =
    useMemo(
      () =>
        entities.filter(
          (entity) =>
            entity.entity_type ===
            "cash_box"
        ).length,
      [entities]
    );

  return (
    <div className="fin-verticalView fin-entitiesView">
      <div className="fin-panel fin-listPanel">
        <SectionTitle
          icon={Landmark}
          title="Bancos, cuentas y cajas"
          description="Primero revisá las entidades creadas y sus saldos; debajo podés dar de alta un banco, una cuenta o una caja nueva."
        />

        <div className="fin-currentAccountMetrics">
          <div className="metric-card">
            <span>
              Cuentas bancarias
            </span>

            <strong>
              {bankAccountsCount}
            </strong>
          </div>

          <div className="metric-card">
            <span>Cajas</span>

            <strong>
              {cashBoxesCount}
            </strong>
          </div>

          <div className="metric-card">
            <span>
              Saldo total · ARS
            </span>

            <strong>
              {money(
                balanceSummary.ARS,
                "ARS"
              )}
            </strong>
          </div>

          <div className="metric-card">
            <span>
              Saldo total · USD
            </span>

            <strong>
              {money(
                balanceSummary.USD,
                "USD"
              )}
            </strong>
          </div>
        </div>

        <h4 className="fin-subTitle">
          Bancos disponibles
        </h4>

        <div className="fin-tableWrap">
          <table>
            <thead>
              <tr>
                <th>Banco</th>
                <th>Alias</th>
                <th>Acciones</th>
              </tr>
            </thead>

            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan="3">
                    Cargando bancos...
                  </td>
                </tr>
              )}

              {!isLoading &&
                banks.length === 0 && (
                  <tr>
                    <td colSpan="3">
                      No hay bancos
                      creados.
                    </td>
                  </tr>
                )}

              {!isLoading &&
                banks.map((bank) => (
                  <tr key={bank.id}>
                    <td>
                      {bank.name}
                    </td>

                    <td>
                      {bank.short_name ||
                        "-"}
                    </td>

                    <td>
                      <button
                        type="button"
                        className="mini-btn danger"
                        onClick={() =>
                          deleteBank(bank)
                        }
                      >
                        <Trash2
                          size={14}
                        />{" "}
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        <h4 className="fin-subTitle">
          Detalle de cuentas y cajas
        </h4>

        <div className="fin-tableWrap large">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Tipo</th>
                <th>Banco</th>
                <th>Moneda</th>
                <th>
                  Saldo inicial
                </th>
                <th>
                  Saldo actual
                </th>
                <th>Acciones</th>
              </tr>
            </thead>

            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan="7">
                    Cargando cuentas y
                    cajas...
                  </td>
                </tr>
              )}

              {!isLoading &&
                entities.length ===
                  0 && (
                  <tr>
                    <td colSpan="7">
                      No hay cuentas o
                      cajas creadas.
                    </td>
                  </tr>
                )}

              {!isLoading &&
                entities.map(
                  (entity) => (
                    <tr
                      key={entity.id}
                    >
                      <td>
                        {entity.name}
                      </td>

                      <td>
                        {entity.entity_type ===
                        "cash_box"
                          ? "Caja"
                          : "Cuenta bancaria"}
                      </td>

                      <td>
                        {entity.bank
                          ?.name ||
                          "-"}
                      </td>

                      <td>
                        {currencyLabel(
                          entity.currency
                        )}
                      </td>

                      <td>
                        {money(
                          entity.opening_balance ||
                            0,
                          entity.currency
                        )}
                      </td>

                      <td>
                        <strong
                          className={
                            Number(
                              entity.current_balance ||
                                0
                            ) < 0
                              ? "fin-negativeAmount"
                              : ""
                          }
                        >
                          {money(
                            entity.current_balance ||
                              0,
                            entity.currency
                          )}
                        </strong>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="mini-btn fin-btn-danger"
                          onClick={() =>
                            deleteEntity(
                              entity
                            )
                          }
                        >
                          <Trash2
                            size={14}
                          />{" "}
                          Eliminar
                        </button>
                      </td>
                    </tr>
                  )
                )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="fin-createStack">
        <div className="fin-panel fin-createPanel">
          <SectionTitle
            icon={Landmark}
            title="Agregar banco"
            description="Creá el banco para luego asociarlo a cuentas bancarias o cheques."
          />

          <form
            onSubmit={createBank}
            className="fin-formGrid"
          >
            <div className="fin-field">
              <label>
                Nombre del banco
              </label>

              <input
                placeholder="Ej: Santander"
                value={
                  bankForm.name
                }
                onChange={(event) =>
                  setBankForm({
                    ...bankForm,
                    name:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Nombre corto
              </label>

              <input
                placeholder="Ej: SAN"
                value={
                  bankForm.short_name
                }
                onChange={(event) =>
                  setBankForm({
                    ...bankForm,
                    short_name:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <button
              type="submit"
              disabled={
                isCreatingBank
              }
            >
              {isCreatingBank
                ? "Guardando..."
                : "Guardar banco"}
            </button>
          </form>
        </div>

        <div className="fin-panel fin-createPanel">
          <SectionTitle
            icon={Wallet}
            title="Agregar cuenta o caja"
            description="Definí dónde está el dinero y dónde impactarán los movimientos."
          />

          <form
            onSubmit={createEntity}
            className="fin-formGrid"
          >
            <div className="fin-field">
              <label>
                Tipo de entidad
              </label>

              <select
                value={
                  entityForm.entity_type
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    entity_type:
                      event.target
                        .value,

                    bank_id:
                      event.target
                        .value ===
                      "cash_box"
                        ? ""
                        : entityForm.bank_id,
                  })
                }
              >
                <option value="bank_account">
                  Cuenta bancaria
                </option>

                <option value="cash_box">
                  Caja
                </option>
              </select>
            </div>

            {entityForm.entity_type ===
              "bank_account" && (
              <div className="fin-field">
                <label>
                  Banco asociado
                </label>

                <select
                  value={
                    entityForm.bank_id
                  }
                  onChange={(event) =>
                    setEntityForm({
                      ...entityForm,

                      bank_id:
                        event.target
                          .value,
                    })
                  }
                >
                  <option value="">
                    Seleccionar banco
                  </option>

                  {banks.map(
                    (bank) => (
                      <option
                        key={
                          bank.id
                        }
                        value={
                          bank.id
                        }
                      >
                        {bank.name}
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            <div className="fin-field">
              <label>
                Nombre visible
              </label>

              <input
                placeholder="Ej: Santander Principal pesos / Caja Central"
                value={
                  entityForm.name
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    name:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Moneda
              </label>

              <select
                value={
                  entityForm.currency
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    currency:
                      event.target
                        .value,
                  })
                }
              >
                <option value="ARS">
                  Pesos
                </option>

                <option value="USD">
                  USD
                </option>
              </select>
            </div>

            <div className="fin-field">
              <label>
                Número de cuenta
              </label>

              <input
                placeholder="Solo si aplica"
                value={
                  entityForm.account_number
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    account_number:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>CBU</label>

              <input
                placeholder="Solo si aplica"
                value={
                  entityForm.cbu
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    cbu:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>Alias</label>

              <input
                placeholder="Alias bancario o nombre corto interno"
                value={
                  entityForm.alias
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    alias:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Saldo inicial
              </label>

              <input
                type="number"
                step="0.01"
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="0"
                value={
                  entityForm.opening_balance
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    opening_balance:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field full">
              <label>Notas</label>

              <textarea
                placeholder="Observaciones internas sobre la cuenta o caja"
                value={
                  entityForm.notes
                }
                onChange={(event) =>
                  setEntityForm({
                    ...entityForm,

                    notes:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <button
              type="submit"
              disabled={
                isCreatingEntity
              }
            >
              {isCreatingEntity
                ? "Guardando..."
                : "Guardar entidad financiera"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
