-- 012 · Logo para los documentos: quien puede ver un documento puede imprimirlo con el logo,
-- sin necesitar permisos de otro módulo. Primero el de documentos de producción; si no hay,
-- el de los datos de la empresa.
begin;

create or replace function public.empresa_logo_documentos(p_empresa uuid)
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if auth.uid() is null or not (
    private.has_permission(p_empresa,'stock_remitos','ver')
    or private.has_permission(p_empresa,'produccion_ordenes','ver')
    or private.has_permission(p_empresa,'compras_ordenes','ver')
    or private.has_permission(p_empresa,'ventas','ver')) then
    raise exception 'Sin acceso a los documentos de la empresa' using errcode='42501';
  end if;
  return coalesce(
    (select nullif(c.logo,'') from public.produccion_documentos_config c where c.empresa_id=p_empresa),
    (select nullif(p.logo,'') from public.empresas_perfil p where p.empresa_id=p_empresa),
    '');
end;
$function$;

revoke all on function public.empresa_logo_documentos(uuid) from public, anon, authenticated, service_role;
grant execute on function public.empresa_logo_documentos(uuid) to authenticated;

commit;
