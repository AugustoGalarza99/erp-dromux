# Funciones

_Generado por `documentar.mjs`; no editar a mano._

«Aplicación» = la puede llamar un usuario con sesión (cada una controla sus permisos). El resto son internas.

| Función | Uso | Parámetros | Tablas que menciona |
|---|---|---|---|
| access_audit_events_list | Aplicación | p_company uuid, p_page integer | ajustes_auditoria_accesos, ajustes_roles |
| activate_item_lots | Aplicación | p_company uuid, p_item uuid | empresas, stock_depositos, stock_items, stock_lotes, stock_lotes_aperturas, stock_lotes_saldos, stock_saldos |
| add_exchange_rate | Aplicación | p_company uuid, p_type uuid, p_rate numeric, p_date date | empresas, finanzas_cotizaciones, finanzas_tipos_cambio |
| add_exchange_rate_type | Aplicación | p_company uuid, p_name text | finanzas_tipos_cambio |
| adjust_sale | Aplicación | p_company uuid, p_sale uuid, p_kind text, p_reason text, p_lines jsonb, p_request_id uuid | facturacion_comprobantes, stock_lotes, stock_remitos, ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas, ventas_pedidos, ventas_pedidos_lineas |
| adjust_supplier_prices | Aplicación | p_company uuid, p_supplier uuid, p_item uuid, p_percent numeric, p_request_id uuid | compras_proveedores, compras_proveedores_ajustes_precio, compras_proveedores_items, empresas, stock_items |
| archived_records | Aplicación | p_company uuid, p_resource text, p_search text, p_page integer | finanzas_cotizaciones, stock_items |
| assign_customer_price_list | Aplicación | p_company uuid, p_customer uuid, p_list uuid | ventas_clientes, ventas_clientes_listas, ventas_listas_precios |
| assign_sale_payment_account | Aplicación | p_company uuid, p_payment uuid, p_account uuid | finanzas_cobros_cuentas, finanzas_cuentas, ventas_cobros |
| begin_support_session | Aplicación | p_company uuid, p_reason text | empresas, empresas_usuarios, private.soporte_accesos, private.soporte_operadores, private.soporte_sesiones |
| bulk_price_change | Aplicación | p_company uuid, p_list uuid, p_mode text, p_percent numeric, p_item_ids uuid[], p_apply boolean, p_reason text, p_request_id uuid | stock_items, ventas_listas_items, ventas_listas_items_metodo, ventas_listas_precios, ventas_precios_antiduplicado |
| cancel_production_job | Aplicación | p_company uuid, p_job uuid, p_reason text | produccion_ordenes, produccion_ordenes_eventos, produccion_planes |
| cancel_production_plan | Aplicación | p_company uuid, p_plan uuid | produccion_ordenes, produccion_planes |
| cancel_purchase_order | Aplicación | p_company uuid, p_order uuid | compras_ordenes, empresas |
| cancel_purchase_request | Aplicación | p_company uuid, p_request uuid | compras_pedidos |
| cancel_supplier_payment_order | Aplicación | p_company uuid, p_payment uuid | compras_pagos, empresas |
| cleanup_preview | Aplicación | p_company uuid, p_resource text, p_id uuid | compras_ordenes, compras_ordenes_lineas, compras_proveedores, compras_proveedores_items, produccion_formulas, produccion_formulas_lineas, produccion_ordenes, produccion_ordenes_eventos, produccion_planes, stock_items, stock_saldos |
| cleanup_record | Aplicación | p_company uuid, p_resource text, p_id uuid, p_action text | compras_proveedores_items, empresas, produccion_formulas_lineas, produccion_ordenes_reservas, produccion_reservas_ubicaciones, stock_items, private.produccion_solicitudes_eliminadas |
| company_members | Aplicación | p_company uuid | ajustes_perfiles, ajustes_roles, empresas_usuarios |
| complete_production_now | Aplicación | p_company uuid, p_product uuid, p_planned_quantity numeric, p_actual_quantity numeric, p_warehouse uuid, p_output_lot text, p_expires_on date, p_note text, p_variance_note text, p_inputs jsonb, p_request_id uuid, p_finish_request_id uuid, p_plan uuid | produccion_fabricaciones_antiduplicado |
| complete_production_plan | Interna | p_company uuid, p_plan uuid, p_request_id uuid, p_inputs jsonb, p_output_lot text, p_expires_on date | produccion_formulas, produccion_planes |
| confirm_supplier_payment_order | Aplicación | p_company uuid, p_payment uuid | compras_pagos, compras_pagos_lineas, empresas |
| convert_purchase_request | Aplicación | p_company uuid, p_request uuid, p_supplier uuid, p_note text, p_lines jsonb, p_request_id uuid | compras_ordenes_antiduplicado, compras_pedidos |
| create_company | Aplicación | p_name text | ajustes_perfiles, ajustes_permisos_catalogo, ajustes_roles, ajustes_roles_permisos, empresas, empresas_usuarios |
| create_company_role | Aplicación | p_company uuid, p_name text, p_code text, p_permissions jsonb | ajustes_roles, ajustes_roles_permisos |
| create_production_job | Aplicación | p_company uuid, p_product uuid, p_quantity numeric, p_warehouse uuid, p_due_on date, p_note text, p_request_id uuid, p_plan uuid | produccion_formulas, produccion_formulas_lineas, produccion_ordenes, produccion_planes, stock_depositos, stock_items |
| create_production_plan | Aplicación | p_company uuid, p_product uuid, p_quantity numeric, p_warehouse uuid, p_due_on date, p_note text, p_request_id uuid | produccion_formulas, produccion_formulas_lineas, produccion_planes, stock_depositos, stock_items, stock_unidades |
| create_production_work_order | Aplicación | p_company uuid, p_product uuid, p_quantity numeric, p_warehouse uuid, p_due date, p_note text, p_request uuid, p_plan uuid, p_options jsonb, p_finish jsonb | empresas, produccion_ordenes |
| create_purchase_order | Interna | p_company uuid, p_supplier uuid, p_note text, p_lines jsonb | compras_ordenes, compras_ordenes_lineas, compras_proveedores, empresas, empresas_numeradores, stock_items, stock_unidades |
| create_purchase_order_once | Aplicación | p_company uuid, p_supplier uuid, p_note text, p_lines jsonb, p_request_id uuid | compras_ordenes_antiduplicado |
| create_purchase_request | Aplicación | p_company uuid, p_note text, p_needed_by date, p_priority text, p_lines jsonb, p_request_id uuid | compras_pedidos, compras_pedidos_antiduplicado, compras_pedidos_lineas, empresas, empresas_numeradores, stock_items, stock_unidades |
| create_quote | Aplicación | p_company uuid, p_customer uuid, p_name text, p_tax_id text, p_email text, p_phone text, p_address text, p_valid_until date, p_note text, p_show_tax boolean, p_lines jsonb, p_request_id uuid, p_tax_included boolean, p_list uuid | ajustes_perfiles, empresas, empresas_numeradores, stock_items, stock_unidades, ventas_clientes, ventas_precios_config, ventas_presupuestos, ventas_presupuestos_lineas |
| create_supplier_payment_order | Aplicación | p_company uuid, p_supplier uuid, p_account uuid, p_on date, p_note text, p_reference text, p_lines jsonb, p_request uuid | compras_ordenes, compras_ordenes_lineas, compras_pagos, compras_pagos_lineas, compras_proveedores, empresas, empresas_numeradores, finanzas_cuentas, finanzas_movimientos |
| create_treasury_account | Aplicación | p_company uuid, p_name text, p_kind text, p_opening numeric | finanzas_cuentas |
| empresa_logo_documentos | Aplicación | p_empresa uuid | empresas_perfil, produccion_documentos_config |
| end_support_session | Aplicación |  | private.soporte_sesiones |
| erp_admin_price_list_rows | Aplicación | p_company uuid, p_list uuid, p_search text, p_filter text, p_page integer, p_page_size integer | ventas_listas_precios, ventas_precios_config |
| erp_admin_product_costs | Aplicación | p_company uuid, p_search text |  |
| erp_admin_sales_profit_detail | Aplicación | p_company uuid, p_from date, p_to date, p_search text, p_page integer | ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| erp_admin_sales_profit_summary | Aplicación | p_company uuid | ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| erp_can_manufacture | Aplicación | p_company uuid, p_product uuid, p_quantity numeric | produccion_formulas, produccion_formulas_lineas, produccion_ordenes, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_saldos, stock_unidades |
| erp_company_profile | Aplicación | p_company uuid | empresas, empresas_perfil |
| erp_dashboard | Aplicación | p_company uuid | compras_ordenes, produccion_formulas, stock_items, ventas |
| erp_operational_dashboard | Aplicación | p_company uuid | compras_ordenes, produccion_planes, stock_items, stock_saldos, ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| erp_operational_report | Aplicación | p_company uuid, p_from date, p_to date | compras_ordenes, produccion_fabricaciones, produccion_ordenes, ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| erp_price_list_history | Aplicación | p_company uuid, p_list uuid, p_item uuid, p_page integer | ajustes_perfiles, stock_items, ventas_listas_items_historial |
| erp_price_list_rows | Aplicación | p_company uuid, p_list uuid, p_search text, p_only_missing boolean, p_page integer, p_page_size integer | stock_unidades, ventas_items_config, ventas_listas_precios, ventas_precios_config |
| erp_price_settings | Aplicación | p_company uuid | ventas_precios_config |
| erp_product_costs | Interna | p_company uuid, p_search text | produccion_formulas, stock_items, stock_unidades |
| erp_production_alerts | Aplicación | p_company uuid | produccion_ordenes, produccion_ordenes_eventos, produccion_ordenes_reservas, stock_items, stock_unidades |
| erp_production_dashboard | Aplicación | p_company uuid | produccion_ordenes, stock_items |
| erp_public_price_list | Aplicación | p_company uuid, p_search text | stock_items, stock_unidades |
| erp_quote_detail | Aplicación | p_company uuid, p_quote uuid | ventas_presupuestos, ventas_presupuestos_lineas |
| erp_quotes_page | Aplicación | p_company uuid, p_search text, p_status text, p_page integer, p_size integer | ventas_presupuestos, ventas_presupuestos_lineas |
| erp_replenishment_forecast | Aplicación | p_company uuid | compras_ordenes, compras_ordenes_lineas, compras_proveedores, compras_proveedores_items, produccion_formulas, produccion_ordenes, produccion_ordenes_eventos, produccion_ordenes_reservas, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_movimientos, stock_saldos, stock_unidades |
| erp_resolve_sale_price | Aplicación | p_company uuid, p_customer uuid, p_item uuid | ventas_clientes |
| erp_sale_discount_policy | Aplicación | p_company uuid | ventas_precios_config |
| erp_sale_prices | Aplicación | p_company uuid, p_customer uuid, p_items uuid[], p_list uuid | stock_items, ventas_clientes, ventas_listas_precios |
| erp_sales_profit_summary | Interna | p_company uuid | ventas_ajustes_lineas, ventas_lineas |
| erp_set_finished_product_price | Aplicación | p_company uuid, p_item uuid, p_price numeric | stock_items |
| exchange_rate_overview | Aplicación | p_company uuid | finanzas_cotizaciones, finanzas_tipos_cambio |
| facturacion_anotar_intento | Interna | p_empresa uuid, p_comprobante uuid, p_numero bigint | facturacion_comprobantes |
| facturacion_crear | Aplicación | p_empresa uuid, p_datos jsonb, p_solicitud uuid | empresas, facturacion_comprobantes, facturacion_comprobantes_lineas, ventas, ventas_pedidos |
| facturacion_descartar | Aplicación | p_empresa uuid, p_comprobante uuid | facturacion_comprobantes |
| facturacion_detalle | Aplicación | p_empresa uuid, p_comprobante uuid | facturacion_comprobantes, facturacion_comprobantes_lineas |
| facturacion_eliminar_punto_venta | Aplicación | p_empresa uuid, p_punto uuid | facturacion_comprobantes, facturacion_puntos_venta |
| facturacion_guardar_acceso | Interna | p_entorno text, p_token text, p_firma text, p_vence timestamp with time zone | private.facturacion_accesos |
| facturacion_guardar_opciones | Aplicación | p_empresa uuid, p_datos jsonb | empresas, facturacion_config |
| facturacion_guardar_punto_venta | Aplicación | p_empresa uuid, p_punto uuid, p_datos jsonb | empresas, facturacion_comprobantes, facturacion_puntos_venta |
| facturacion_iniciar_envio | Interna | p_empresa uuid, p_comprobante uuid, p_numero bigint | empresas, facturacion_comprobantes, facturacion_comprobantes_lineas, ventas, ventas_pedidos |
| facturacion_libro_iva | Aplicación | p_empresa uuid, p_desde date, p_hasta date | facturacion_comprobantes |
| facturacion_marcas | Aplicación | p_empresa uuid, p_pedidos uuid[], p_ventas uuid[] | ventas, ventas_pedidos |
| facturacion_opciones | Aplicación | p_empresa uuid | empresas_perfil, facturacion_comprobantes, facturacion_config, facturacion_puntos_venta |
| facturacion_pagina_comprobantes | Aplicación | p_empresa uuid, p_busqueda text, p_estado text, p_desde date, p_hasta date, p_pagina integer, p_tamano integer | facturacion_comprobantes |
| facturacion_pagina_por_facturar | Aplicación | p_empresa uuid, p_busqueda text, p_filtro text, p_pagina integer, p_tamano integer | facturacion_comprobantes, facturacion_config, ventas, ventas_aplicaciones, ventas_pedidos, ventas_recibos |
| facturacion_para_enviar | Interna | p_empresa uuid, p_comprobante uuid | empresas, facturacion_comprobantes |
| facturacion_puede_enviar | Aplicación | p_empresa uuid, p_comprobante uuid | facturacion_comprobantes |
| facturacion_registrar_respuesta | Interna | p_empresa uuid, p_comprobante uuid, p_respuesta jsonb | facturacion_comprobantes |
| facturacion_reintentar_cuenta | Aplicación | p_empresa uuid, p_comprobante uuid | facturacion_comprobantes |
| facturacion_revisar | Aplicación | p_empresa uuid, p_datos jsonb |  |
| facturacion_tomar_acceso | Interna | p_entorno text | private.facturacion_accesos |
| finish_production_job | Aplicación | p_company uuid, p_job uuid, p_actual_quantity numeric, p_output_lot text, p_expires_on date, p_variance_note text, p_request_id uuid | produccion_fabricaciones, produccion_ordenes, produccion_ordenes_eventos, produccion_planes, stock_items |
| finish_production_job_adjusted | Aplicación | p_company uuid, p_job uuid, p_actual_quantity numeric, p_output_lot text, p_expires_on date, p_variance_note text, p_request_id uuid, p_adjustments jsonb, p_packaging jsonb | produccion_ordenes, produccion_ordenes_eventos, stock_items, stock_unidades |
| get_item_detail | Aplicación | p_company uuid, p_item uuid | stock_categorias, stock_items, stock_unidades |
| import_items | Aplicación | p_company uuid, p_rows jsonb |  |
| import_price_list_items | Aplicación | p_company uuid, p_list uuid, p_rows jsonb, p_apply boolean, p_reason text, p_request_id uuid | stock_items, ventas_listas_items, ventas_listas_precios, ventas_precios_antiduplicado |
| issue_delivery_note | Aplicación | p_company uuid, p_kind text, p_job uuid, p_recipient text, p_note text, p_lines jsonb, p_request uuid | empresas, empresas_numeradores, produccion_ordenes, produccion_ordenes_eventos, stock_depositos, stock_items, stock_remitos, stock_remitos_lineas, stock_unidades |
| issue_production_material | Aplicación | p_company uuid, p_job uuid, p_component uuid, p_warehouse uuid, p_lot text, p_quantity numeric, p_note text, p_request_id uuid | produccion_fabricaciones, produccion_ordenes, produccion_ordenes_eventos, stock_items |
| issue_sale_delivery_note | Aplicación | p_company uuid, p_sale uuid, p_recipient text, p_note text, p_lines jsonb, p_request uuid | empresas, empresas_numeradores, stock_remitos, stock_remitos_lineas, ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| item_cost_context | Aplicación | p_company uuid, p_item uuid | compras_proveedores, compras_proveedores_items |
| list_production_items | Aplicación | p_company uuid, p_include_inactive boolean | produccion_formulas, stock_items, stock_unidades |
| list_production_jobs | Aplicación | p_company uuid | produccion_ordenes, produccion_ordenes_eventos |
| list_production_plans | Aplicación | p_company uuid | produccion_planes |
| list_production_runs | Aplicación | p_company uuid | produccion_fabricaciones, produccion_fabricaciones_lineas |
| my_company_access | Aplicación |  | ajustes_roles, empresas, empresas_usuarios, private.soporte_operadores |
| post_production_run | Aplicación | p_company uuid, p_product uuid, p_request_id uuid, p_quantity numeric, p_warehouse uuid, p_output_lot text, p_expires_on date, p_note text, p_inputs jsonb | produccion_fabricaciones, produccion_fabricaciones_lineas, produccion_formulas, produccion_formulas_lineas, stock_items |
| post_sale | Aplicación | p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_mark text |  |
| post_sale_payment | Aplicación | p_company uuid, p_sale uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text, p_note text, p_request_id uuid | ventas, ventas_cobros |
| post_sale_payment_to_account | Aplicación | p_company uuid, p_sale uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text, p_note text, p_request_id uuid, p_account uuid | finanzas_cobros_cuentas, finanzas_cuentas |
| post_sale_with_payment | Aplicación | p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_payment_request_id uuid, p_payment_mode text, p_amount numeric, p_method text, p_account uuid, p_mark text | finanzas_cuentas, ventas, ventas_cobros_antiduplicado |
| post_stock_operation | Aplicación | p_company uuid, p_item uuid, p_warehouse uuid, p_to_warehouse uuid, p_kind text, p_quantity numeric, p_note text, p_request_id uuid, p_lot_code text, p_expires_on date | empresas, produccion_ordenes, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_operaciones, stock_saldos, ventas_pedidos_lineas |
| post_treasury_entry | Aplicación | p_company uuid, p_account uuid, p_kind text, p_amount numeric, p_order uuid, p_note text, p_on date, p_request uuid, p_target uuid | compras_ordenes, compras_ordenes_lineas, empresas, finanzas_cuentas, finanzas_movimientos |
| preview_item_import | Aplicación | p_company uuid, p_rows jsonb |  |
| produccion_anular_envasado | Aplicación | p_empresa uuid, p_envasado uuid, p_motivo text | empresas, produccion_envasados, produccion_envasados_lineas, stock_items, stock_saldos |
| produccion_asignar_envase_vacio | Aplicación | p_empresa uuid, p_tipo uuid, p_item uuid | empresas, produccion_tipos_envase, stock_items |
| produccion_cancelar_orden_con_etapas | Aplicación | p_empresa uuid, p_orden uuid, p_motivo text | produccion_ordenes, produccion_ordenes_eventos |
| produccion_crear_orden_con_etapas | Aplicación | p_empresa uuid, p_producto uuid, p_cantidad numeric, p_deposito uuid, p_fecha date, p_nota text, p_solicitud uuid, p_plan uuid, p_opciones jsonb | produccion_ordenes |
| produccion_crear_presentaciones | Aplicación | p_empresa uuid, p_granel uuid, p_tipos uuid[] | empresas, produccion_formulas, produccion_formulas_lineas, produccion_presentaciones, produccion_tipos_envase, stock_items, stock_unidades |
| produccion_disponibilidad_por_etapas | Aplicación | p_empresa uuid, p_producto uuid, p_cantidad numeric | produccion_formulas, produccion_formulas_lineas, produccion_ordenes, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_saldos, stock_unidades |
| produccion_envasados_pagina | Aplicación | p_empresa uuid, p_granel uuid, p_pagina integer | produccion_envasados, produccion_envasados_lineas, produccion_ordenes, stock_items, stock_unidades |
| produccion_envasar | Aplicación | p_empresa uuid, p_granel uuid, p_orden uuid, p_deposito_origen uuid, p_deposito_destino uuid, p_lote text, p_lineas jsonb, p_merma numeric, p_nota text, p_solicitud uuid | empresas, empresas_numeradores, produccion_envasados, produccion_envasados_lineas, produccion_fabricaciones, produccion_formulas, produccion_formulas_lineas, produccion_ordenes, produccion_presentaciones, stock_items, stock_lotes |
| produccion_guardar_controles_documento | Aplicación | p_empresa uuid, p_controles jsonb | empresas, produccion_documentos_config |
| produccion_guardar_formula_con_carga | Aplicación | p_empresa uuid, p_producto uuid, p_cantidad_base numeric, p_unidad_carga uuid, p_usa_rendimiento boolean, p_factor_rendimiento numeric, p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb | produccion_formulas, stock_items, stock_unidades |
| produccion_guardar_formula_procesos | Aplicación | p_empresa uuid, p_producto uuid, p_cantidad_base numeric, p_usa_rendimiento boolean, p_factor_rendimiento numeric, p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb | produccion_formulas, produccion_formulas_procesos, produccion_formulas_procesos_lineas |
| produccion_importar_formula | Aplicación | p_empresa uuid, p_producto uuid, p_version_esperada integer, p_cantidad_base numeric, p_unidad_carga uuid, p_usa_rendimiento boolean, p_factor_rendimiento numeric, p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb | produccion_formulas |
| produccion_presentaciones_de | Aplicación | p_empresa uuid, p_granel uuid | produccion_presentaciones, produccion_tipos_envase, stock_items, stock_saldos, stock_unidades |
| produccion_previsualizar_etapas | Aplicación | p_empresa uuid, p_producto uuid, p_cantidad numeric | produccion_formulas, produccion_formulas_lineas |
| production_formula_cost | Aplicación | p_company uuid, p_product uuid |  |
| production_output_by_product | Aplicación | p_company uuid, p_from date, p_to date, p_search text, p_limit integer, p_offset integer, p_tz text | produccion_ordenes, stock_items, stock_unidades |
| production_output_summary | Aplicación | p_company uuid, p_from date, p_to date, p_bucket text, p_product uuid, p_tz text | produccion_ordenes, stock_items, stock_unidades |
| purchase_item_options | Aplicación | p_company uuid, p_search text | stock_items, stock_unidades |
| purchase_material_options | Aplicación | p_company uuid, p_search text, p_supplier uuid | compras_proveedores_items, stock_items, stock_unidades |
| purchase_receivable_lines | Aplicación | p_company uuid, p_order uuid | compras_ordenes_lineas, stock_items |
| purchase_request_item_options | Aplicación | p_company uuid, p_search text | stock_items, stock_unidades |
| purchase_supplier_quotes | Aplicación | p_company uuid, p_supplier uuid, p_item uuid | compras_proveedores, compras_proveedores_items, stock_items, stock_unidades |
| purchase_suppliers_for_items | Aplicación | p_company uuid, p_items uuid[] | compras_proveedores, compras_proveedores_items, stock_items |
| recalculate_production_reservations | Aplicación | p_company uuid |  |
| receive_purchase_order | Aplicación | p_company uuid, p_order uuid, p_request_id uuid, p_note text, p_lines jsonb | compras_ordenes, compras_ordenes_lineas, compras_recepciones, compras_recepciones_lineas, empresas, stock_depositos, stock_operaciones |
| refund_sale_credit | Aplicación | p_company uuid, p_sale uuid, p_account uuid, p_amount numeric, p_reason text, p_request_id uuid | ventas, ventas_reintegros |
| reject_purchase_request | Aplicación | p_company uuid, p_request uuid, p_reason text | compras_pedidos |
| remove_price_list_item | Aplicación | p_company uuid, p_list uuid, p_item uuid, p_reason text | ventas_listas_items, ventas_listas_items_historial, ventas_listas_items_metodo, ventas_listas_precios |
| restore_archived_record | Aplicación | p_company uuid, p_resource text, p_id uuid | compras_proveedores_items, finanzas_tipos_cambio, produccion_formulas_lineas, stock_items |
| return_production_material | Aplicación | p_company uuid, p_job uuid, p_issue uuid, p_quantity numeric, p_note text, p_request_id uuid | produccion_ordenes, produccion_ordenes_eventos, stock_lotes |
| reverse_sale_payment | Aplicación | p_company uuid, p_payment uuid, p_reason text | ventas, ventas_cobros, ventas_cobros_reversiones |
| rls_auto_enable | Aplicación |  |  |
| sale_credit_balance | Aplicación | p_company uuid, p_sale uuid | ventas, ventas_ajustes, ventas_aplicaciones, ventas_recibos, ventas_reintegros |
| sale_receivables | Aplicación | p_company uuid, p_page integer, p_search text |  |
| save_company_profile | Aplicación | p_company uuid, p_legal_name text, p_tax_id text, p_tax_condition text, p_address text, p_phone text, p_email text, p_website text, p_logo text | empresas_perfil |
| save_item_sale_settings | Aplicación | p_company uuid, p_item uuid, p_tax numeric, p_content numeric, p_content_unit uuid | stock_items, ventas_items_config |
| save_item_with_cost | Aplicación | p_company uuid, p_item uuid, p_row jsonb, p_expected_updated_at timestamp with time zone, p_preserve_cost boolean |  |
| save_price_list | Aplicación | p_company uuid, p_id uuid, p_name text, p_currency text, p_valid_from date, p_valid_to date, p_is_default boolean, p_base_list uuid, p_base_discount numeric, p_rounding_step numeric, p_note text, p_archived boolean | ventas_listas_precios |
| save_price_settings | Aplicación | p_company uuid, p_default_tax numeric, p_min_margin numeric, p_commission numeric, p_structure numeric, p_max_discount numeric | ventas_precios_config |
| save_production_document_settings | Aplicación | p_company uuid, p_logo text, p_code text, p_revision text, p_labels jsonb | empresas, produccion_documentos_config |
| save_production_formula | Aplicación | p_company uuid, p_product uuid, p_batch_quantity numeric, p_lines jsonb | produccion_formulas, produccion_formulas_lineas, stock_items |
| save_production_formula_v2 | Aplicación | p_company uuid, p_product uuid, p_batch_quantity numeric, p_lines jsonb, p_yield_enabled boolean, p_yield_factor numeric | stock_items |
| save_production_packaging_type | Aplicación | p_company uuid, p_id uuid, p_name text, p_capacity numeric, p_unit uuid, p_active boolean | empresas, produccion_tipos_envase, stock_unidades |
| save_production_work_details | Aplicación | p_company uuid, p_job uuid, p_counts jsonb, p_observations jsonb, p_expected timestamp with time zone | empresas, produccion_ordenes |
| save_supplier_quote | Aplicación | p_company uuid, p_supplier uuid, p_item uuid, p_price numeric, p_sku text, p_currency text, p_exchange_type uuid, p_adjustment numeric, p_expected_updated_at timestamp with time zone, p_create_only boolean | compras_proveedores_items, empresas |
| set_company_member | Aplicación | p_company uuid, p_user uuid, p_role uuid, p_active boolean | ajustes_roles, empresas, empresas_usuarios |
| set_preferred_supplier | Aplicación | p_company uuid, p_item uuid, p_supplier uuid | compras_proveedores, compras_proveedores_items |
| set_price_list_item | Aplicación | p_company uuid, p_list uuid, p_item uuid, p_method text, p_value numeric, p_reason text | stock_items, ventas_listas_precios |
| set_quote_status | Aplicación | p_company uuid, p_quote uuid, p_status text | ventas_pedidos, ventas_presupuestos, ventas_presupuestos_estados |
| start_production_job | Aplicación | p_company uuid, p_job uuid | produccion_ordenes |
| stock_familias_presentacion | Aplicación | p_empresa uuid, p_busqueda text, p_pagina integer | produccion_presentaciones, produccion_tipos_envase, stock_items, stock_saldos, stock_unidades |
| stock_item_options | Aplicación | p_company uuid, p_search text | stock_items, stock_unidades |
| stock_lot_breakdown | Aplicación | p_company uuid, p_item uuid | stock_depositos, stock_lotes, stock_lotes_saldos |
| stock_lot_options | Aplicación | p_company uuid, p_item uuid, p_warehouse uuid | stock_lotes, stock_lotes_saldos |
| stock_summary | Aplicación | p_company uuid, p_page integer, p_search text | stock_items, stock_saldos, stock_unidades |
| stock_warehouse_options | Aplicación | p_company uuid, p_search text | stock_depositos |
| supplier_account | Aplicación | p_company uuid, p_supplier uuid, p_from date, p_to date, p_page integer | compras_ordenes, compras_recepciones, compras_recepciones_lineas, finanzas_movimientos |
| supplier_adjustment_preview | Aplicación | p_company uuid, p_supplier uuid, p_item uuid, p_percent numeric | compras_proveedores, compras_proveedores_items, stock_items |
| supplier_cost_comparison | Aplicación | p_company uuid, p_supplier uuid, p_item uuid | compras_proveedores, compras_proveedores_items, finanzas_tipos_cambio, stock_items, stock_unidades |
| supplier_directory | Aplicación | p_company uuid, p_search text, p_page integer | compras_proveedores, compras_proveedores_items |
| supplier_payable_orders | Aplicación | p_company uuid, p_supplier uuid, p_page integer | compras_ordenes, compras_ordenes_lineas, finanzas_movimientos |
| supplier_purchase_statistics | Aplicación | p_company uuid, p_from date, p_to date | compras_ordenes, compras_ordenes_lineas, compras_recepciones, compras_recepciones_lineas |
| supplier_quote_catalog | Aplicación | p_company uuid, p_supplier uuid, p_item uuid, p_search text, p_page integer | compras_proveedores, compras_proveedores_items, finanzas_tipos_cambio, stock_items, stock_unidades |
| treasury_activity | Aplicación | p_company uuid | finanzas_cobros_cuentas, finanzas_movimientos, ventas, ventas_cobros, ventas_cobros_reversiones, ventas_recibos |
| treasury_balances | Aplicación | p_company uuid | finanzas_cobros_cuentas, finanzas_cuentas, finanzas_movimientos, ventas_cobros, ventas_cobros_reversiones |
| update_company_role | Aplicación | p_company uuid, p_role uuid, p_name text, p_permissions jsonb | ajustes_roles, ajustes_roles_permisos |
| ventas_anular_liquidacion | Aplicación | p_empresa uuid, p_liquidacion uuid, p_motivo text | ventas_comisiones_liquidaciones, ventas_comisiones_pagos |
| ventas_anular_pago_liquidacion | Aplicación | p_empresa uuid, p_liquidacion uuid, p_motivo text | finanzas_movimientos, ventas_comisiones_liquidaciones, ventas_comisiones_pagos |
| ventas_anular_recibo | Aplicación | p_empresa uuid, p_recibo uuid, p_motivo text | ventas_recibos |
| ventas_aplicar_a_favor | Aplicación | p_empresa uuid, p_cliente uuid, p_aplicaciones jsonb, p_solicitud uuid | empresas, ventas, ventas_aplicaciones, ventas_clientes |
| ventas_autorizar_pedido | Aplicación | p_empresa uuid, p_pedido uuid, p_aprobar boolean, p_motivo text, p_confirma_limite boolean | empresas, ventas_clientes, ventas_pedidos, ventas_pedidos_estados |
| ventas_cancelar_pedido | Aplicación | p_empresa uuid, p_pedido uuid, p_motivo text | empresas, ventas_pedidos, ventas_pedidos_estados, ventas_pedidos_lineas |
| ventas_comision_de_venta | Aplicación | p_empresa uuid, p_venta uuid | ventas_comisiones, ventas_comisiones_partes |
| ventas_confirmar_recepcion | Aplicación | p_empresa uuid, p_remito uuid, p_recibio text | empresas, stock_remitos, ventas |
| ventas_corregir_comision | Aplicación | p_empresa uuid, p_venta uuid, p_vendedor uuid, p_motivo text | empresas, ventas, ventas_comisiones, ventas_comisiones_partes, ventas_precios_config, ventas_vendedores |
| ventas_crear_pedido | Aplicación | p_empresa uuid, p_datos jsonb, p_solicitud uuid | empresas, empresas_numeradores, ventas_clientes, ventas_pedidos, ventas_pedidos_estados, ventas_pedidos_lineas, ventas_presupuestos, ventas_presupuestos_estados |
| ventas_cuenta_cliente | Aplicación | p_empresa uuid, p_cliente uuid, p_desde date, p_hasta date, p_pagina integer | ventas_aplicaciones, ventas_clientes, ventas_pedidos, ventas_recibos |
| ventas_dar_de_baja_apartado | Aplicación | p_empresa uuid, p_item uuid, p_deposito uuid, p_cantidad numeric, p_motivo text, p_solicitud uuid, p_lote text, p_vencimiento date |  |
| ventas_datos_de_remitos | Aplicación | p_empresa uuid, p_ventas uuid[] | ventas |
| ventas_detalle_comisiones | Aplicación | p_empresa uuid, p_persona uuid, p_hasta date, p_filtro text, p_busqueda text, p_pagina integer, p_tamano integer | ventas, ventas_pedidos |
| ventas_detalle_liquidacion | Aplicación | p_empresa uuid, p_liquidacion uuid | finanzas_cuentas, ventas, ventas_comisiones_liquidaciones, ventas_comisiones_liquidaciones_lineas, ventas_comisiones_pagos, ventas_pedidos |
| ventas_detalle_pedido | Aplicación | p_empresa uuid, p_pedido uuid | produccion_ordenes, ventas_listas_precios, ventas_pedidos, ventas_pedidos_estados, ventas_pedidos_fabricaciones, ventas_pedidos_lineas, ventas_presupuestos |
| ventas_detalle_recibo | Aplicación | p_empresa uuid, p_recibo uuid | finanzas_cheques, finanzas_cobros_cuentas, finanzas_cuentas, ventas, ventas_aplicaciones, ventas_cobros, ventas_pedidos, ventas_recibos |
| ventas_devolver_dinero | Aplicación | p_empresa uuid, p_cliente uuid, p_datos jsonb, p_solicitud uuid | empresas, finanzas_cuentas, ventas, ventas_clientes, ventas_reintegros |
| ventas_eliminar_cliente | Aplicación | p_empresa uuid, p_cliente uuid | ventas_clientes |
| ventas_eliminar_tipo_cliente | Aplicación | p_empresa uuid, p_tipo uuid | ventas_clientes_tipos |
| ventas_entregar_pedido | Aplicación | p_empresa uuid, p_pedido uuid, p_datos jsonb, p_solicitud uuid | empresas, empresas_numeradores, produccion_fabricaciones, stock_depositos, stock_items, stock_lotes, stock_remitos, stock_remitos_lineas, ventas, ventas_lineas, ventas_pedidos, ventas_pedidos_lineas |
| ventas_estadisticas | Aplicación | p_empresa uuid, p_desde date, p_hasta date | ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_clientes, ventas_lineas, ventas_listas_precios |
| ventas_fabricar_faltante | Aplicación | p_empresa uuid, p_pedido uuid, p_lineas jsonb, p_deposito uuid, p_fecha date, p_solicitud uuid | produccion_ordenes, stock_items, ventas_pedidos, ventas_pedidos_fabricaciones, ventas_pedidos_lineas |
| ventas_guardar_cliente | Aplicación | p_empresa uuid, p_cliente uuid, p_datos jsonb | empresas, empresas_usuarios, ventas_clientes, ventas_clientes_listas, ventas_clientes_tipos, ventas_listas_precios |
| ventas_guardar_opciones | Aplicación | p_empresa uuid, p_opciones jsonb | ventas_pedidos_lineas, ventas_precios_config |
| ventas_guardar_opciones_comisiones | Aplicación | p_empresa uuid, p_datos jsonb | empresas, ventas_precios_config |
| ventas_guardar_porcentajes | Aplicación | p_empresa uuid, p_porcentajes jsonb | empresas, ventas_comisiones_porcentajes, ventas_listas_precios, ventas_vendedores |
| ventas_guardar_tipo_cliente | Aplicación | p_empresa uuid, p_tipo uuid, p_nombre text, p_lista uuid, p_activo boolean | ventas_clientes_tipos, ventas_listas_precios |
| ventas_guardar_vendedor | Aplicación | p_empresa uuid, p_persona uuid, p_datos jsonb | empresas, empresas_usuarios, ventas_vendedores, ventas_vendedores_equipos |
| ventas_liquidar_comisiones | Aplicación | p_empresa uuid, p_hasta date, p_personas jsonb, p_solicitud uuid | empresas, empresas_numeradores, ventas_comisiones_liquidaciones, ventas_comisiones_liquidaciones_lineas, ventas_precios_config |
| ventas_listas_para_cliente | Aplicación | p_empresa uuid, p_cliente uuid | ventas_clientes, ventas_listas_precios |
| ventas_opciones | Aplicación | p_empresa uuid |  |
| ventas_opciones_comisiones | Aplicación | p_empresa uuid | empresas_usuarios, ventas_comisiones_porcentajes, ventas_listas_precios, ventas_precios_config, ventas_vendedores, ventas_vendedores_equipos |
| ventas_pagar_liquidacion | Aplicación | p_empresa uuid, p_liquidacion uuid, p_datos jsonb, p_solicitud uuid | empresas, finanzas_cuentas, ventas_comisiones_liquidaciones, ventas_comisiones_pagos |
| ventas_pagina_deudores | Aplicación | p_empresa uuid, p_busqueda text, p_filtro text, p_marca text, p_vendedor uuid, p_pagina integer, p_tamano integer | ventas_clientes |
| ventas_pagina_entregas | Aplicación | p_empresa uuid, p_busqueda text, p_filtro text, p_pagina integer, p_tamano integer | stock_items, ventas_pedidos, ventas_pedidos_lineas |
| ventas_pagina_liquidaciones | Aplicación | p_empresa uuid, p_persona uuid, p_estado text, p_pagina integer, p_tamano integer | ventas_comisiones_liquidaciones, ventas_comisiones_pagos |
| ventas_pagina_pedidos | Aplicación | p_empresa uuid, p_busqueda text, p_filtro text, p_pagina integer, p_tamano integer | produccion_ordenes, stock_items, ventas_pedidos, ventas_pedidos_fabricaciones, ventas_pedidos_lineas |
| ventas_personas | Aplicación | p_empresa uuid | empresas_usuarios |
| ventas_preparar_entrega | Aplicación | p_empresa uuid, p_pedido uuid | produccion_ordenes, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_saldos, ventas_pedidos, ventas_pedidos_lineas |
| ventas_registrar_recibo | Aplicación | p_empresa uuid, p_datos jsonb, p_solicitud uuid | compras_proveedores, empresas, finanzas_cuentas, ventas, ventas_clientes, ventas_pedidos, ventas_recibos |
| ventas_resumen_comisiones | Aplicación | p_empresa uuid, p_hasta date, p_busqueda text, p_pagina integer, p_tamano integer | ventas_comisiones, ventas_comisiones_liquidaciones, ventas_comisiones_pagos, ventas_comisiones_partes, ventas_vendedores |
| ventas_revisar_pedido | Aplicación | p_empresa uuid, p_datos jsonb | stock_items |
| ventas_sin_vendedor | Aplicación | p_empresa uuid, p_busqueda text, p_pagina integer, p_tamano integer | ventas, ventas_comisiones |
| ventas_situacion_cliente | Aplicación | p_empresa uuid, p_cliente uuid | ventas_clientes |
| ventas_vender_mostrador | Aplicación | p_empresa uuid, p_datos jsonb, p_solicitud uuid | ventas |
| void_delivery_note | Aplicación | p_company uuid, p_note uuid, p_reason text | produccion_ordenes, produccion_ordenes_eventos, stock_lotes, stock_remitos, stock_remitos_lineas, stock_remitos_reversiones, ventas |
| private.access_audit_immutable | Interna |  |  |
| private.autor_de_ventas_visible | Interna | p_company uuid |  |
| private.can_operate_production | Interna | p_company uuid |  |
| private.can_post_stock | Interna | p_company uuid | compras_recepciones, produccion_ordenes, ventas, ventas_ajustes |
| private.can_receive_purchase | Interna | p_company uuid |  |
| private.can_see_production_costs | Interna | p_company uuid |  |
| private.can_see_reference_cost | Interna | p_company uuid |  |
| private.check_infinite_stock_change | Interna |  | produccion_ordenes, produccion_ordenes_reservas, stock_saldos |
| private.check_item_catalogs | Interna |  | stock_categorias, stock_unidades |
| private.check_reference_fx_cost | Interna |  | finanzas_tipos_cambio |
| private.check_stock_catalog_deactivation | Interna |  | stock_saldos |
| private.check_supplier_item | Interna |  | compras_proveedores, finanzas_tipos_cambio, stock_items |
| private.cleanup_has_references | Interna | p_company uuid, p_resource text, p_id uuid | produccion_fabricaciones, produccion_formulas_lineas, produccion_ordenes, produccion_planes |
| private.cleanup_target | Interna | p_resource text |  |
| private.current_fx_rate | Interna | p_company uuid, p_type uuid | finanzas_cotizaciones |
| private.documento_normalizado | Interna | p_tipo text, p_numero text |  |
| private.erp_production_alerts | Interna | p_company uuid | produccion_ordenes, stock_items, stock_saldos, stock_unidades |
| private.etiqueta_soporte | Interna | p_company uuid, p_user uuid | empresas_usuarios, private.soporte_accesos |
| private.facturacion_alicuota | Interna | p_porcentaje numeric |  |
| private.facturacion_aplicar_en_cuenta | Interna | p_empresa uuid, p_comprobante uuid | empresas_numeradores, facturacion_comprobantes, facturacion_comprobantes_lineas, ventas, ventas_ajustes, ventas_clientes, ventas_pedidos |
| private.facturacion_calcular | Interna | p_empresa uuid, p_datos jsonb | empresas_perfil, facturacion_comprobantes, facturacion_comprobantes_lineas, facturacion_config, facturacion_puntos_venta, ventas, ventas_pedidos |
| private.facturacion_comprobante_protegido | Interna |  |  |
| private.facturacion_entorno | Interna | p_empresa uuid | facturacion_config |
| private.facturacion_exigir_condicion | Interna |  | facturacion_config |
| private.facturacion_faltantes | Interna | p_empresa uuid | empresas_perfil, facturacion_config, facturacion_puntos_venta |
| private.facturacion_nombre | Interna | p_clase text, p_letra text |  |
| private.facturacion_numero | Interna | p_punto integer, p_numero bigint |  |
| private.facturacion_parametro | Interna | p_codigo text, p_fecha date | private.facturacion_parametros |
| private.facturacion_pasar_a_cuenta | Interna | p_empresa uuid, p_comprobante uuid | facturacion_comprobantes |
| private.facturacion_receptor | Interna | p_empresa uuid, p_cliente uuid, p_emisor text, p_venta uuid, p_dato jsonb | ventas, ventas_clientes |
| private.facturacion_repartir_credito | Interna | p_empresa uuid, p_pedido uuid, p_venta uuid, p_lineas jsonb, p_suma_iva boolean | ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| private.facturacion_saldos | Interna | p_empresa uuid, p_pedidos uuid[], p_ventas uuid[] | facturacion_comprobantes, facturacion_comprobantes_lineas, ventas, ventas_ajustes_lineas, ventas_lineas, ventas_pedidos_lineas |
| private.facturacion_situaciones | Interna | p_empresa uuid, p_pedidos uuid[], p_ventas uuid[] | facturacion_comprobantes, ventas, ventas_pedidos |
| private.facturacion_suma_iva | Interna | p_empresa uuid | facturacion_config |
| private.facturacion_visible | Interna | p_empresa uuid, p_vendedor uuid, p_autor uuid |  |
| private.finanzas_cheque_cobrado | Interna |  | finanzas_cheques |
| private.get_user_role | Interna | p_company uuid | ajustes_roles, empresas, empresas_usuarios |
| private.guard_archived_formula_edit | Interna |  |  |
| private.guard_archived_recipe | Interna |  | produccion_formulas, private.produccion_solicitudes_eliminadas |
| private.guard_purchase_supplier_item | Interna |  | compras_ordenes, compras_proveedores_items, stock_items |
| private.has_permission | Interna | p_company uuid, p_resource text, p_action text | ajustes_permisos_catalogo, ajustes_roles_permisos, empresas, empresas_usuarios |
| private.import_items | Interna | p_company uuid, p_rows jsonb | stock_items |
| private.is_company_member | Interna | p_company uuid | empresas, empresas_usuarios |
| private.issue_production_material | Interna | p_company uuid, p_job uuid, p_component uuid, p_warehouse uuid, p_lot text, p_quantity numeric, p_note text, p_request_id uuid | produccion_fabricaciones, produccion_ordenes, produccion_ordenes_eventos, stock_items |
| private.leer_numero | Interna | p_datos jsonb, p_clave text, p_etiqueta text |  |
| private.leer_uuid | Interna | p_datos jsonb, p_clave text, p_etiqueta text |  |
| private.lista_vigente | Interna | p_empresa uuid, p_lista uuid | ventas_listas_precios |
| private.log_access_event | Interna | p_company uuid, p_action text, p_user uuid, p_role uuid, p_detail jsonb | ajustes_auditoria_accesos |
| private.module_enabled | Interna | p_company uuid, p_resource text | ajustes_permisos_catalogo, empresas |
| private.nombre_de_usuario | Interna | p_empresa uuid, p_usuario uuid | ajustes_perfiles |
| private.post_stock_operation | Interna | p_company uuid, p_item uuid, p_warehouse uuid, p_to_warehouse uuid, p_kind text, p_quantity numeric, p_note text, p_request_id uuid, p_lot_code text, p_expires_on date | empresas, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_movimientos, stock_operaciones, stock_saldos, stock_unidades |
| private.precio_en_lista | Interna | p_empresa uuid, p_lista uuid, p_item uuid | ventas_listas_items, ventas_listas_precios |
| private.precio_habitual | Interna | p_empresa uuid, p_cliente uuid, p_item uuid |  |
| private.prepare_item_import | Interna | p_company uuid, p_rows jsonb, p_existing uuid | compras_proveedores, compras_proveedores_items, empresas, finanzas_tipos_cambio, stock_categorias, stock_items, stock_unidades |
| private.prepare_production_document | Interna |  | empresas_numeradores, produccion_documentos_config, produccion_formulas, stock_items, stock_unidades |
| private.prevent_infinite_physical_movement | Interna |  | stock_items |
| private.prevent_late_lot_tracking | Interna |  | stock_lotes, stock_lotes_saldos, stock_saldos |
| private.prevent_preferred_quote_deletion | Interna |  |  |
| private.prevent_stock_unit_change | Interna |  | stock_movimientos |
| private.prevent_supplier_price_unit_mismatch | Interna |  | compras_proveedores_items |
| private.price_compute | Interna | p_method text, p_value numeric, p_cost numeric, p_step numeric |  |
| private.price_costs | Interna | p_company uuid, p_items uuid[] | produccion_formulas, stock_items |
| private.price_effective | Interna | p_company uuid, p_list uuid, p_term text | stock_items, stock_unidades, ventas_listas_items, ventas_listas_items_metodo, ventas_listas_precios |
| private.price_history_immutable | Interna |  |  |
| private.price_item_cost | Interna | p_company uuid, p_item uuid |  |
| private.price_lists_guard | Interna |  | ventas_listas_items, ventas_listas_precios |
| private.price_require_admin | Interna | p_company uuid, p_cost boolean |  |
| private.price_require_cost_view | Interna | p_company uuid |  |
| private.price_round | Interna | p numeric, p_step numeric |  |
| private.price_write | Interna | p_company uuid, p_list uuid, p_item uuid, p_new numeric, p_method text, p_value numeric, p_cost numeric, p_keep_cost boolean, p_source text, p_reason text | ventas_listas_items, ventas_listas_items_historial, ventas_listas_items_metodo |
| private.produccion_expandir_etapas | Interna | p_company uuid, p_lineas jsonb, p_ruta uuid[], p_nivel integer, p_madre integer, p_nodos jsonb | produccion_formulas, produccion_formulas_lineas, stock_items, stock_unidades |
| private.produccion_proteger_tipo_envase | Interna |  | produccion_presentaciones |
| private.produccion_reservado | Interna | p_empresa uuid, p_item uuid | produccion_ordenes, produccion_reservas_ubicaciones |
| private.production_unit_cost | Interna | p_company uuid, p_item uuid, p_path uuid[] | produccion_formulas, produccion_formulas_lineas, stock_items |
| private.protect_archived_activity | Interna |  |  |
| private.protect_preferred_material_cost | Interna |  | compras_proveedores_items |
| private.puede_autorizar_ventas | Interna | p_empresa uuid |  |
| private.purchase_request_lines_immutable | Interna |  |  |
| private.purchase_requests_guard | Interna |  |  |
| private.quote_lines_immutable | Interna |  |  |
| private.quotes_guard | Interna |  |  |
| private.rebalance_production_on_event | Interna |  |  |
| private.rebalance_production_reservations | Interna | p_company uuid | produccion_ordenes, produccion_ordenes_reservas, produccion_reservas_ubicaciones |
| private.rebalance_production_reservations_item | Interna | p_company uuid, p_item uuid | produccion_ordenes, produccion_ordenes_eventos, produccion_ordenes_reservas, produccion_reservas_ubicaciones, stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_saldos |
| private.refresh_fx_costs | Interna |  | compras_proveedores_items, stock_items |
| private.refresh_quote_cost | Interna |  |  |
| private.reject_stock_history_mutation | Interna |  |  |
| private.reject_stock_operation_mutation | Interna |  |  |
| private.release_closed_production_job | Interna |  |  |
| private.reserve_new_production_job | Interna |  | produccion_ordenes_reservas |
| private.row_has_cost | Interna | p_row jsonb |  |
| private.sale_resolve_price | Interna | p_company uuid, p_customer uuid, p_item uuid, p_list uuid | stock_items, ventas_items_config, ventas_listas_precios, ventas_precios_config |
| private.save_item_with_cost | Interna | p_company uuid, p_item uuid, p_row jsonb, p_expected_updated_at timestamp with time zone, p_preserve_cost boolean | compras_proveedores, compras_proveedores_items, finanzas_tipos_cambio, stock_categorias, stock_items, stock_unidades |
| private.save_role_permissions | Interna | p_company uuid, p_role uuid, p_permissions jsonb | ajustes_permisos_catalogo, ajustes_roles, ajustes_roles_permisos |
| private.snapshot_purchase_item_name | Interna |  | stock_items |
| private.snapshot_work_options | Interna | p_company uuid, p_options jsonb | produccion_documentos_config, produccion_tipos_envase, stock_unidades |
| private.stock_utilizable | Interna | p_empresa uuid, p_item uuid | stock_depositos, stock_items, stock_lotes, stock_lotes_saldos, stock_saldos |
| private.strip_snapshot_cost | Interna | p_snapshot jsonb |  |
| private.support_session_active | Interna | p_company uuid | empresas, private.soporte_operadores, private.soporte_sesiones |
| private.sync_preferred_material_cost | Interna | p_company uuid, p_item uuid | compras_proveedores_items, stock_items |
| private.touch_item_updated_at | Interna |  |  |
| private.venta_visible | Interna | p_empresa uuid, p_venta uuid | ventas |
| private.ventas_ajustar_reservas | Interna | p_empresa uuid, p_item uuid | stock_items, ventas_pedidos, ventas_pedidos_lineas |
| private.ventas_anotar_comision | Interna |  | empresas_usuarios, ventas_clientes, ventas_comisiones, ventas_pedidos, ventas_precios_config, ventas_vendedores |
| private.ventas_anotar_estado | Interna | p_empresa uuid, p_pedido uuid, p_anterior text, p_nuevo text, p_motivo text | ventas_pedidos, ventas_pedidos_estados |
| private.ventas_anotar_partes | Interna | p_empresa uuid, p_venta uuid, p_vendedor uuid, p_solo_vendedor boolean | empresas_usuarios, ventas, ventas_comisiones_partes, ventas_lineas, ventas_vendedores, ventas_vendedores_equipos |
| private.ventas_apartar_pedido | Interna | p_empresa uuid, p_pedido uuid | ventas_pedidos_lineas |
| private.ventas_aplicacion_controlada | Interna |  | ventas, ventas_aplicaciones, ventas_recibos, ventas_reintegros |
| private.ventas_asignar_fabricado | Interna |  | ventas_pedidos_fabricaciones, ventas_pedidos_lineas |
| private.ventas_calcular_pedido | Interna | p_empresa uuid, p_datos jsonb | empresas_usuarios, stock_items, stock_unidades, ventas_clientes, ventas_listas_precios, ventas_pedidos, ventas_presupuestos, ventas_presupuestos_lineas |
| private.ventas_cliente_documento | Interna |  |  |
| private.ventas_cliente_mostrador | Interna | p_empresa uuid | ventas_clientes |
| private.ventas_comision_porcentaje | Interna | p_empresa uuid, p_papel text, p_persona uuid, p_lista uuid, p_fecha date | ventas_comisiones_porcentajes |
| private.ventas_comision_protegida | Interna |  |  |
| private.ventas_comisiones_a_cargo | Interna | p_empresa uuid, p_persona uuid | ventas_vendedores, ventas_vendedores_equipos |
| private.ventas_comisiones_de_todos | Interna | p_empresa uuid |  |
| private.ventas_comisiones_ganadas | Interna | p_empresa uuid, p_hasta date, p_persona uuid, p_venta uuid | ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_aplicaciones, ventas_comisiones, ventas_comisiones_partes, ventas_lineas, ventas_recibos |
| private.ventas_comisiones_saldos | Interna | p_empresa uuid, p_hasta date, p_persona uuid | ventas_comisiones_liquidaciones, ventas_comisiones_liquidaciones_lineas |
| private.ventas_completar_reservas | Interna | p_empresa uuid, p_item uuid | stock_items, ventas_pedidos, ventas_pedidos_lineas |
| private.ventas_configuracion | Interna | p_empresa uuid | ventas_precios_config |
| private.ventas_contacto | Interna | p_dato jsonb |  |
| private.ventas_cuenta_completa | Interna | p_empresa uuid, p_cliente uuid | ventas_clientes |
| private.ventas_de_persona_visible | Interna | p_empresa uuid, p_vendedor uuid |  |
| private.ventas_descontar_entrega | Interna | p_empresa uuid, p_pedido uuid, p_item uuid, p_cantidad numeric | ventas_pedidos_lineas |
| private.ventas_deshacer_recibo | Interna | p_empresa uuid, p_recibo uuid, p_motivo text | finanzas_cheques, finanzas_cobros_cuentas, ventas_aplicaciones, ventas_cobros, ventas_cobros_reversiones, ventas_recibos |
| private.ventas_deuda | Interna | p_empresa uuid, p_cliente uuid | ventas_pedidos, ventas_pedidos_lineas |
| private.ventas_entregas_de_pedido | Interna | p_empresa uuid, p_pedido uuid, p_con_importes boolean | stock_remitos, ventas, ventas_ajustes, ventas_ajustes_lineas, ventas_lineas |
| private.ventas_faltantes | Interna | p_empresa uuid, p_pedido uuid | produccion_formulas, produccion_ordenes, stock_items, ventas_pedidos_fabricaciones, ventas_pedidos_lineas |
| private.ventas_guardar_recibo | Interna | p_empresa uuid, p_cliente uuid, p_pedido uuid, p_fecha date, p_nota text, p_medios jsonb, p_aplicaciones jsonb, p_solicitud uuid, p_envio jsonb | empresas_numeradores, finanzas_cheques, finanzas_cobros_cuentas, ventas, ventas_aplicaciones, ventas_clientes, ventas_cobros, ventas_recibos |
| private.ventas_guardar_reintegro | Interna | p_empresa uuid, p_cliente uuid, p_venta uuid, p_cuenta uuid, p_medio text, p_importe numeric, p_motivo text, p_solicitud uuid | ventas_aplicaciones, ventas_reintegros |
| private.ventas_liberar_sobrante | Interna | p_empresa uuid, p_venta uuid, p_autor uuid | ventas_aplicaciones, ventas_recibos |
| private.ventas_lista_de_datos | Interna | p_lista jsonb, p_campos text[], p_obligatorio text, p_nombre text |  |
| private.ventas_listas_permitidas | Interna | p_empresa uuid, p_cliente uuid | ventas_clientes, ventas_clientes_listas, ventas_clientes_tipos, ventas_listas_precios |
| private.ventas_mostrador_protegido | Interna |  |  |
| private.ventas_movimientos_cuenta | Interna | p_empresa uuid, p_cliente uuid | ventas, ventas_ajustes, ventas_pedidos, ventas_recibos, ventas_reintegros |
| private.ventas_pedido_en_entrega | Interna | p_empresa uuid | ventas |
| private.ventas_pedido_protegido | Interna |  |  |
| private.ventas_pedido_visible | Interna | p_empresa uuid, p_autor uuid, p_vendedor uuid |  |
| private.ventas_pendiente | Interna | p_empresa uuid, p_venta uuid | ventas, ventas_ajustes, ventas_aplicaciones |
| private.ventas_producto_suelto | Interna | p_empresa uuid, p_dato jsonb | ventas_precios_config |
| private.ventas_recibo_protegido | Interna |  |  |
| private.ventas_recibos_disponibles | Interna | p_empresa uuid, p_cliente uuid | ventas_aplicaciones, ventas_pedidos, ventas_recibos |
| private.ventas_reserva_activa | Interna | p_empresa uuid |  |
| private.ventas_reservado | Interna | p_empresa uuid, p_item uuid | ventas_pedidos_lineas |
| private.ventas_saldos | Interna | p_empresa uuid, p_cliente uuid | ventas, ventas_ajustes, ventas_aplicaciones, ventas_pedidos |
| private.ventas_tomar_comisiones | Interna | p_empresa uuid, p_persona uuid |  |
| private.ventas_tomar_cuenta | Interna | p_empresa uuid, p_cliente uuid |  |
| private.ventas_usar_disponible | Interna | p_empresa uuid, p_cliente uuid, p_venta uuid, p_importe numeric, p_origen text, p_pedido uuid, p_solicitud uuid | ventas_aplicaciones |
| private.ventas_vender | Interna | p_company uuid, p_customer uuid, p_contacto jsonb, p_note text, p_lines jsonb, p_request_id uuid, p_mark text, p_cobro text | empresas, empresas_numeradores, produccion_fabricaciones, stock_depositos, stock_items, stock_unidades, ventas, ventas_clientes, ventas_lineas, ventas_precios_config |
