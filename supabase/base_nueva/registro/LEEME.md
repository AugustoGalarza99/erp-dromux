# Registro de la base de datos

_Generado por `documentar.mjs`; no editar a mano._

104 tablas, 365 funciones, 90 reglas de acceso por fila, 80 automatismos.

Detalle por módulo en cada archivo; funciones en [funciones.md](funciones.md); historial en [BITACORA.md](BITACORA.md).
Solo describe la estructura: los datos de las empresas no se guardan en el proyecto.

| Tabla | Para qué sirve |
|---|---|
| [empresas](empresas.md) | Cada empresa: nombre, si está activa y qué módulos tiene habilitados. |
| [empresas_numeradores](empresas.md) | Próximo número de cada tipo de documento por empresa. |
| [empresas_perfil](empresas.md) | Datos fiscales, contacto y logo de la empresa. |
| [empresas_usuarios](empresas.md) | Qué usuarios pertenecen a cada empresa y con qué rol. |
| [ajustes_auditoria_accesos](ajustes.md) | Historial de cambios de roles y usuarios. |
| [ajustes_perfiles](ajustes.md) | Nombre visible de cada usuario. |
| [ajustes_permisos_catalogo](ajustes.md) | Lista fija de permisos que existen en el sistema. |
| [ajustes_roles](ajustes.md) | Roles definidos por cada empresa. |
| [ajustes_roles_permisos](ajustes.md) | Qué puede ver o hacer cada rol. |
| [inicio_alertas_leidas](inicio.md) | Avisos que cada usuario ya marcó como leídos. |
| [stock_categorias](stock.md) | Categorías de ítems. |
| [stock_depositos](stock.md) | Depósitos. |
| [stock_items](stock.md) | Materias primas, insumos, semielaborados y productos. |
| [stock_lotes](stock.md) | Lotes y vencimientos de ítems que los usan. |
| [stock_lotes_aperturas](stock.md) | Registro de cuando un ítem con stock empezó a usar lotes. |
| [stock_lotes_saldos](stock.md) | Existencia actual por lote y depósito. |
| [stock_movimientos](stock.md) | Renglones de historial de stock con saldo resultante. |
| [stock_operaciones](stock.md) | Cada ingreso, egreso o transferencia registrada. |
| [stock_remitos](stock.md) | Remitos de entrega y quién recibió. |
| [stock_remitos_lineas](stock.md) | Ítems de cada remito. |
| [stock_remitos_reversiones](stock.md) | Movimientos que revierten un remito anulado. |
| [stock_saldos](stock.md) | Existencia actual por ítem y depósito. |
| [stock_unidades](stock.md) | Unidades de medida. |
| [produccion_documentos_config](produccion.md) | Logo y datos de los documentos de producción. |
| [produccion_envasados](produccion.md) | Operaciones de envasado: granel consumido, merma y anulación. |
| [produccion_envasados_lineas](produccion.md) | Presentaciones ingresadas y materiales consumidos en cada envasado. |
| [produccion_fabricaciones](produccion.md) | Fabricaciones registradas. |
| [produccion_fabricaciones_antiduplicado](produccion.md) | Evita registrar dos veces una fabricación en un paso. |
| [produccion_fabricaciones_lineas](produccion.md) | Materiales consumidos en cada fabricación. |
| [produccion_formulas](produccion.md) | Fórmula o receta de cada producto. |
| [produccion_formulas_lineas](produccion.md) | Componentes y cantidades de cada fórmula. |
| [produccion_formulas_procesos](produccion.md) | Procesos internos de una fórmula (opcionales), con sus instrucciones. |
| [produccion_formulas_procesos_lineas](produccion.md) | Componentes y cantidades de cada proceso de una fórmula. |
| [produccion_ordenes](produccion.md) | Órdenes de fabricación. |
| [produccion_ordenes_eventos](produccion.md) | Entregas y devoluciones de material de cada orden. |
| [produccion_ordenes_reservas](produccion.md) | Cantidad que cada orden tiene reservada por componente. |
| [produccion_planes](produccion.md) | Planificación de fabricación. |
| [produccion_presentaciones](produccion.md) | Qué producto resulta de envasar un granel en cada tipo de envase. |
| [produccion_reservas_ubicaciones](produccion.md) | De qué depósito y lote sale cada reserva. |
| [produccion_tipos_envase](produccion.md) | Envases y presentaciones. |
| [compras_ordenes](compras.md) | Órdenes de compra. |
| [compras_ordenes_antiduplicado](compras.md) | Evita crear dos veces una orden de compra. |
| [compras_ordenes_lineas](compras.md) | Ítems de cada orden de compra. |
| [compras_pagos](compras.md) | Órdenes de pago a proveedores. |
| [compras_pagos_lineas](compras.md) | Compras que cubre cada pago. |
| [compras_pedidos](compras.md) | Pedidos internos de compra. |
| [compras_pedidos_antiduplicado](compras.md) | Evita crear dos veces un pedido interno. |
| [compras_pedidos_lineas](compras.md) | Ítems de cada pedido interno. |
| [compras_proveedores](compras.md) | Proveedores. |
| [compras_proveedores_ajustes_precio](compras.md) | Historial de aumentos o rebajas de precios de proveedor. |
| [compras_proveedores_items](compras.md) | Precio de cada ítem según cada proveedor. |
| [compras_recepciones](compras.md) | Recepciones de mercadería. |
| [compras_recepciones_lineas](compras.md) | Ítems recibidos en cada recepción. |
| [ventas](ventas.md) | Ventas directas y entregas de pedidos (una por cada entrega). |
| [ventas_ajustes](ventas.md) | Anulaciones y devoluciones de ventas. |
| [ventas_ajustes_lineas](ventas.md) | Productos de cada anulación o devolución. |
| [ventas_aplicaciones](ventas.md) | Qué parte de cada recibo paga cada venta, o se devolvió. Solo se agrega. |
| [ventas_clientes](ventas.md) | Clientes, con su lista de precios. |
| [ventas_clientes_listas](ventas.md) | Otras listas de precios que puede usar cada cliente, además de la principal. |
| [ventas_clientes_tipos](ventas.md) | Tipos de cliente de cada empresa, con su lista propuesta. |
| [ventas_cobros](ventas.md) | Cada medio de pago de un recibo. |
| [ventas_cobros_antiduplicado](ventas.md) | Evita registrar dos veces una venta con cobro. |
| [ventas_cobros_reversiones](ventas.md) | Cobros anulados. |
| [ventas_comisiones](ventas.md) | De quién es cada venta con comisión y si se gana al cobrar o al vender. |
| [ventas_comisiones_liquidaciones](ventas.md) | Liquidaciones de comisiones: a quién, hasta qué día y cuánto. Se anulan, no se borran. |
| [ventas_comisiones_liquidaciones_lineas](ventas.md) | Detalle por venta de cada liquidación. Un importe negativo descuenta algo pagado de más. |
| [ventas_comisiones_pagos](ventas.md) | Pagos de liquidaciones, con su salida de caja si hay Finanzas. |
| [ventas_comisiones_partes](ventas.md) | Quién cobra por cada venta y con qué porcentaje, según la lista usada. |
| [ventas_comisiones_porcentajes](ventas.md) | Porcentajes por persona, por lista y general, con la fecha desde la que rigen. Solo se agregan. |
| [ventas_items_config](ventas.md) | Impuesto y contenido de venta por producto. |
| [ventas_lineas](ventas.md) | Productos de cada venta o entrega, con su depósito y lote. |
| [ventas_listas_items](ventas.md) | Precio de cada producto en cada lista. |
| [ventas_listas_items_historial](ventas.md) | Historial de cambios de precios. |
| [ventas_listas_items_metodo](ventas.md) | Cómo se calculó cada precio. |
| [ventas_listas_precios](ventas.md) | Listas de precios. |
| [ventas_pedidos](ventas.md) | Pedidos de clientes. |
| [ventas_pedidos_estados](ventas.md) | Historial de cada pedido y quién lo autorizó. |
| [ventas_pedidos_fabricaciones](ventas.md) | Órdenes de fabricación creadas desde un pedido. |
| [ventas_pedidos_lineas](ventas.md) | Productos de cada pedido, con el precio guardado y lo apartado. |
| [ventas_precios_antiduplicado](ventas.md) | Evita aplicar dos veces un cambio masivo de precios. |
| [ventas_precios_config](ventas.md) | Impuesto, márgenes y descuentos por defecto. |
| [ventas_presupuestos](ventas.md) | Cotizaciones. |
| [ventas_presupuestos_estados](ventas.md) | Historial de estados de cada presupuesto. |
| [ventas_presupuestos_lineas](ventas.md) | Productos de cada presupuesto. |
| [ventas_recibos](ventas.md) | Recibos: lo que pagó un cliente de una vez, con uno o varios medios. |
| [ventas_reintegros](ventas.md) | Dinero devuelto a clientes. |
| [ventas_vendedores](ventas.md) | Personas que cobran comisión: si venden, si son gerentes y sobre qué. |
| [ventas_vendedores_equipos](ventas.md) | Qué vendedores tiene a cargo cada gerente. |
| [facturacion_comprobantes](facturacion.md) | Facturas y notas de crédito o débito. No se modifican ni se borran: solo avanzan de estado. |
| [facturacion_comprobantes_lineas](facturacion.md) | Productos o conceptos de cada comprobante. |
| [facturacion_config](facturacion.md) | Datos fiscales de cada empresa: condición de IVA, cuándo factura y si está en prueba o en real. |
| [facturacion_puntos_venta](facturacion.md) | Puntos de venta habilitados en ARCA para facturar. |
| [finanzas_cheques](finanzas.md) | Cheques recibidos: datos y si están en cartera, cobrados o anulados. |
| [finanzas_cobros_cuentas](finanzas.md) | En qué cuenta entró cada cobro. |
| [finanzas_cotizaciones](finanzas.md) | Valor de cada tipo de dólar por fecha. |
| [finanzas_cuentas](finanzas.md) | Cajas y cuentas bancarias. |
| [finanzas_movimientos](finanzas.md) | Ingresos, egresos y transferencias de dinero. |
| [finanzas_tipos_cambio](finanzas.md) | Tipos de dólar definidos por la empresa. |
| [private.facturacion_accesos](interno.md) | (sin descripción: agregarla en descripciones.json) |
| [private.facturacion_parametros](interno.md) | (sin descripción: agregarla en descripciones.json) |
| [private.produccion_solicitudes_eliminadas](interno.md) | Evita que un reintento recree una orden o plan eliminado. |
| [private.soporte_accesos](interno.md) | Historial de accesos de soporte. |
| [private.soporte_operadores](interno.md) | Usuarios habilitados como soporte. |
| [private.soporte_sesiones](interno.md) | Sesiones de soporte abiertas. |
