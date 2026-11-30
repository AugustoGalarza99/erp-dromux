-- Deshace el cambio 012. La aplicación vuelve a leer solo el logo de documentos de producción.
begin;

drop function if exists public.empresa_logo_documentos(uuid);

commit;
