import {
  ArrowRight,
  BadgeDollarSign,
  Banknote,
  BookOpenCheck,
  Building2,
  ClipboardCheck,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  NotebookText,
  Receipt,
  RefreshCcw,
  ShieldCheck,
  TrendingUp,
  Users,
  WalletCards,
} from "lucide-react";

const SECTIONS = [
  {
    icon: LayoutDashboard,
    title: "Resumen",
    text: "Es el tablero de control de Tesorería. Te permite ver rápidamente saldos, movimientos, alertas, cheques y compromisos para entender la situación financiera del concesionario sin revisar cada módulo por separado.",
  },
  {
    icon: Landmark,
    title: "Cajas y bancos",
    text: "Acá se crean las entidades donde realmente está el dinero: cajas, cuentas bancarias y otras cuentas financieras. Cada movimiento que afecta saldo debe quedar asociado a la entidad correspondiente para que los saldos representen la realidad.",
  },
  {
    icon: ClipboardCheck,
    title: "Cierre de caja",
    text: "Sirve para saber si la plata que dice el sistema es la que hay. Abrís la caja, contás billetes o mirás el saldo del banco y el sistema dice si está justo, falta o sobra. En el Historial podés ver quién cerró, imprimir el PDF para firmar y anular con motivo. Si después alguien carga o cambia un movimiento de un período cerrado, el cierre queda marcado en amarillo.",
  },
  {
    icon: TrendingUp,
    title: "Flujo de fondos",
    text: "Te muestra cuánta plata tenés hoy y cuánta va a haber día por día en los próximos 30, 60 o 90 días, según lo que cargaste: cuotas, cheques, deudas con proveedores, créditos y tus gastos fijos. Si en algún día no alcanza, el gráfico se pone rojo y te dice la fecha. Podés cargar una reserva (lo mínimo que querés tener) y ver cuánto podrías usar sin quedarte corto. La solapa \"Evolución y avance del mes\" muestra mes a mes la plata, lo que te deben y lo que debés (de las deudas hay datos desde el 15/12/2026), y cuánto cobraste y pagaste de lo que vencía este mes. En \"¿Y si…?\" probás una compra o un ingreso con fecha y ves cómo se mueve la línea: es solo una prueba, no guarda nada. Es información según lo cargado, no un consejo de inversión.",
  },
  {
    icon: RefreshCcw,
    title: "Movimientos",
    text: "Centraliza ingresos, egresos y transferencias. Sirve para registrar cobros, pagos, gastos y movimientos manuales, indicando concepto, categoría, fecha, contraparte y la caja o cuenta afectada.",
  },
  {
    icon: TrendingUp,
    title: "Visión 360",
    text: "Transforma los movimientos registrados en una lectura financiera: ingresos, gastos, moneda extranjera, principales egresos e historial. Cuanto más ordenados estén los movimientos, más útil será esta vista para analizar el negocio.",
  },
  {
    icon: NotebookText,
    title: "Cheques",
    text: "Permite administrar cheques de terceros y cheques propios. Podés controlar vencimientos, estados y cobros. Al cobrar un cheque de tercero podés registrar el valor nominal, el costo o interés descontado y el monto neto efectivamente acreditado. Tené en cuenta que la caja solo se mueve cuando marcás un cheque como cobrado (de terceros) o como pagado (propios): si no lo marcás, queda pendiente y la caja no se actualiza. Arriba de la lista aparecen avisos con los cheques propios vencidos que todavía no marcaste como pagados y los de terceros que se acercan a los 30 días desde su fecha de pago. En \"Acciones\" > \"Ver detalle y recorrido\" ves, como una línea de tiempo, todo lo que le pasó a cada cheque (desde el 15/12/2026; para los anteriores se muestran las fechas cargadas). Si un cheque rebota, usá \"Rechazado\": antes de confirmar te explica con palabras simples qué pasa con la caja y con las deudas, y después te deja cargar el cheque de reemplazo. Un rechazo no se puede deshacer. Un cheque rechazado se puede eliminar solo cuando no queda ninguna deuda asociada (ni del cliente ni del proveedor); si todavía hay deuda abierta, primero hay que cobrarla o cargar el cheque de reemplazo. IMPORTANTE: los cheques que no marques como cobrados, pagados o entregados NO se borran solos: quedan pendientes hasta que los marques. Solo se limpian automáticamente los ya cobrados, pagados o entregados, 75 días después de su última fecha. Tampoco se puede borrar una venta con un cheque rechazado que todavía tenga deuda abierta. Al cargar un cheque podés indicar si es físico o eCheq: sirve para distinguirlos.",
  },
  {
    icon: CreditCard,
    title: "Cuentas corrientes",
    text: "Sirve para controlar saldos que clientes mantienen con el concesionario y registrar sus entregas o pagos. Es útil cuando una operación no se cancela completamente en el momento y necesitás seguir el saldo pendiente. El administrador puede crear, cobrar y eliminar cuentas corrientes; el contador puede ver y cobrar, pero no puede eliminarlas.",
  },
  {
    icon: Building2,
    title: "Proveedores",
    text: "Organiza proveedores, gastos y cuentas a pagar. Permite registrar obligaciones, vencimientos y pagos para saber qué se debe, a quién, cuándo vence y desde qué medio se canceló.",
  },
  {
    icon: Users,
    title: "Planes de pago",
    text: "Permite crear planes financieros para clientes, generar cuotas, controlar vencimientos y registrar entregas. Ayuda a seguir financiaciones propias del concesionario y saber cuánto pagó y cuánto adeuda cada cliente. También se puede cobrar con uno o varios cheques («Cobrar con cheque»): quedan en Cheques como pendientes, la cuota figura paga y la caja se mueve recién cuando cobrás el cheque. Si lo cargaste por error, usá «Anular cobro» mientras siga pendiente.",
  },
];

export default function InstruccionesTesoreria() {
  return (
    <div className="fin-instructionsPage">
      <section className="fin-instructionsHero">
        <div>
          <span className="fin-eyebrow">Guía completa</span>
          <h2>Cómo usar Tesorería</h2>
          <p>
            Tesorería concentra el circuito financiero del concesionario: dónde está el dinero,
            qué ingresó, qué salió, qué queda por cobrar, qué hay que pagar y qué compromisos
            tienen vencimiento.
          </p>
        </div>
        <div className="fin-instructionsHeroIcon">
          <BookOpenCheck size={30} />
        </div>
      </section>

      <section className="fin-instructionsPurpose">
        <div className="fin-instructionsPurposeIcon">
          <CircleDollarSign size={24} />
        </div>
        <div>
          <h3>¿En qué nos ayuda?</h3>
          <p>
            El objetivo es dejar de manejar la caja del negocio con información dispersa.
            Si los movimientos se registran correctamente, Dromux puede mostrar saldos,
            compromisos, cobranzas y gastos con una trazabilidad mucho más clara para la administración.
          </p>
        </div>
      </section>

      <div className="fin-instructionsModules">
        {SECTIONS.map(({ icon: Icon, title, text }, index) => (
          <article className="fin-instructionsModule" key={title}>
            <div className="fin-instructionsModuleTop">
              <span className="fin-instructionsNumber">{String(index + 1).padStart(2, "0")}</span>
              <div className="fin-instructionsModuleIcon"><Icon size={20} /></div>
            </div>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>

      <section className="fin-instructionsFlow">
        <div className="fin-instructionsSectionTitle">
          <WalletCards size={22} />
          <div>
            <h3>Flujo recomendado para empezar</h3>
            <p>El orden inicial es importante para que después los movimientos queden bien vinculados.</p>
          </div>
        </div>

        <div className="fin-instructionsSteps">
          <div><strong>1</strong><span>Creá primero tus bancos, cuentas y cajas reales.</span></div>
          <ArrowRight size={18} />
          <div><strong>2</strong><span>Definí correctamente sus saldos iniciales y monedas.</span></div>
          <ArrowRight size={18} />
          <div><strong>3</strong><span>Registrá ingresos, gastos y transferencias en la entidad correcta.</span></div>
          <ArrowRight size={18} />
          <div><strong>4</strong><span>Usá los módulos específicos para cheques, clientes, proveedores y planes.</span></div>
          <ArrowRight size={18} />
          <div><strong>5</strong><span>Controlá periódicamente Resumen y Visión 360.</span></div>
        </div>
      </section>

      <div className="fin-instructionsTwoCols">
        <section className="fin-instructionsPanel">
          <div className="fin-instructionsSectionTitle">
            <BadgeDollarSign size={21} />
            <div>
              <h3>Ingresos y egresos</h3>
              <p>La base para que los saldos sean confiables.</p>
            </div>
          </div>
          <p>
            Cada ingreso o egreso debe representar un hecho económico real y quedar asociado a la
            caja o cuenta que recibió o entregó el dinero. Evitá registrar dos veces una operación
            que ya fue generada automáticamente desde otro flujo de Dromux.
          </p>
        </section>

        <section className="fin-instructionsPanel">
          <div className="fin-instructionsSectionTitle">
            <Banknote size={21} />
            <div>
              <h3>Transferencias internas</h3>
              <p>Mover dinero no es generar un ingreso nuevo.</p>
            </div>
          </div>
          <p>
            Cuando el dinero pasa de una caja a una cuenta bancaria, o entre dos cuentas propias,
            utilizá una transferencia entre entidades. Así una entidad disminuye y la otra aumenta
            sin distorsionar los ingresos o gastos reales del negocio. Visión 360 y el resumen del Excel no las
            cuentan como ingreso ni como gasto.
          </p>
        </section>

        <section className="fin-instructionsPanel">
          <div className="fin-instructionsSectionTitle">
            <Receipt size={21} />
            <div>
              <h3>Compromisos pendientes</h3>
              <p>No todo lo registrado significa dinero ya cobrado o pagado.</p>
            </div>
          </div>
          <p>
            Cheques, cuotas, cuentas corrientes y gastos de proveedores pueden representar
            obligaciones futuras. Controlar fechas y estados permite diferenciar lo pendiente
            de lo efectivamente acreditado o cancelado.
          </p>
        </section>

        <section className="fin-instructionsPanel">
          <div className="fin-instructionsSectionTitle">
            <FileSpreadsheet size={21} />
            <div>
              <h3>Exportación a Excel</h3>
              <p>Una copia ordenada de la información financiera del período.</p>
            </div>
          </div>
          <p>
            Desde el encabezado de Tesorería podés seleccionar un rango de fechas y exportar la
            información financiera. Es útil para controles administrativos, conciliaciones,
            análisis externos o para trabajar la información con el área contable.
          </p>
        </section>
      </div>

      <section className="fin-instructionsBestPractices">
        <div className="fin-instructionsSectionTitle">
          <ShieldCheck size={22} />
          <div>
            <h3>Buenas prácticas</h3>
            <p>Para que Tesorería sea realmente útil, la calidad de los datos importa.</p>
          </div>
        </div>
        <div className="fin-instructionsChecklist">
          <div><CheckCircle2 size={17}/><span>Usá una entidad distinta para cada caja o cuenta bancaria real.</span></div>
          <div><CheckCircle2 size={17}/><span>Registrá la fecha en la que el movimiento realmente ocurrió.</span></div>
          <div><CheckCircle2 size={17}/><span>Utilizá conceptos y categorías claras para poder analizar gastos después.</span></div>
          <div><CheckCircle2 size={17}/><span>Revisá vencimientos de cheques, cuotas y proveedores con frecuencia.</span></div>
          <div><CheckCircle2 size={17}/><span>Antes de corregir saldos manualmente, verificá si existe un movimiento faltante o duplicado.</span></div>
          <div><CheckCircle2 size={17}/><span>Marcá los cheques como cobrados o pagados apenas ocurra: hasta entonces la caja no se actualiza y el cheque no se limpia.</span></div>
          <div><CheckCircle2 size={17}/><span>Cerrá cada caja con la frecuencia elegida y explicá toda diferencia.</span></div>
          <div><CheckCircle2 size={17}/><span>Compará periódicamente los saldos de Dromux con tus cajas y bancos reales.</span></div>
        </div>
      </section>

      <div className="fin-instructionsNotice">
        <strong>Importante:</strong> Tesorería es una herramienta de gestión interna del concesionario.
        Ayuda a ordenar y analizar la operatoria financiera, pero no reemplaza la contabilidad,
        conciliaciones bancarias formales, obligaciones impositivas ni el asesoramiento profesional
        que corresponda.
      </div>
    </div>
  );
}
