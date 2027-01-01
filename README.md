# Autosuprema Turn14 API Manager V0.1
Prototipo privado para Netlify Functions. Solo sandbox; no endpoint de órdenes. No contiene credenciales.

1. Descomprimir ZIP. Crear repositorio privado con el contenido de esta carpeta (netlify.toml en raíz).
2. En Netlify importar el repositorio como nuevo proyecto. No usar el drag-and-drop de HTML: se necesitan Functions.
3. Project configuration > Environment variables: TURN14_CLIENT_ID, TURN14_CLIENT_SECRET, MANAGER_PASSWORD (contraseña aleatoria de al menos 16 caracteres). Variables disponibles para Functions. No prefijos públicos. Rotar el secret previamente expuesto antes de usarlo.
4. Deploy/redeploy. Abrir URL HTTPS. Introducir contraseña del manager y pulsar Probar conexión. Luego Marcas, seleccionar ID, consultar página, seleccionar Item ID y consultar producto. Filtro de número de pieza limitado a la página descargada.
5. Para quote usar dirección válida de prueba, no datos de clientes reales. PR como país, state vacío (validar con sandbox), sales_source 1 del ejemplo oficial. No se selecciona carrier. Revisar JSON, fees, shipments y shipping_quote_id. No se crean órdenes.

Token en memoria por instancia de función, renovado al expirar o recibir 401. Sin reintentos automáticos en 429. Contraseña compartida solo para prueba privada; antes de producción agregar autenticación individual, rate limiting persistente y controles de acceso. No publicar URL ni costos. No se persiste historial ni catálogo. No integración Wix/AMS. El sandbox puede tener datos distintos de producción.

Pruebas locales: `node --check netlify/functions/api.mjs`; Netlify CLI opcional para ejecución local con variables configuradas. No se ha realizado llamada real a Turn14.

## V0.2 — conexión central (fase 1)
Configurar CATALOG_DATABASE_URL únicamente en Netlify Functions, usando el usuario dedicado catalog_sync_probe y el pooler de sesión de Supabase con TLS verificado. No usar postgres ni service_role. El botón Probar Supabase verifica permisos y ejecuta una lectura limitada; no importa datos. Requiere la creación previa del rol y política RLS indicados en el chat. Las pruebas anteriores siguen usando el sandbox del proveedor. No se ha probado una conexión remota desde este paquete.

## V0.2.2
Diagnóstico de Supabase por etapa y códigos permitidos. No registra URI, contraseña ni mensajes originales de PostgreSQL. TLS estricto; URI sin parámetros ni fragmentos. Sin cambios de SQL ni importaciones.

## V0.2.2 TLS
Uses the supplied Supabase Root 2021 CA embedded in the backend. TLS certificate and hostname verification remain enabled. No new environment variables or SQL required. Live connection remains to be tested.

## V0.3 Brand Sync (Sandbox)
Set CATALOG_SYNC_DATABASE_URL in Netlify Functions Production only, using catalog_sync_writer. Keep CATALOG_DATABASE_URL unchanged. Deploy the full repository. Run Probar escritura, Prueba con rollback, Previsualizar marcas, then explicitly confirm Importar marcas Sandbox only after reviewing the results. Mixed or unknown authorizations are stored as unknown; raw source is retained privately. No production catalog publication. A failed or uncertain COMMIT must be checked before retrying. Live Netlify and database tests are required. Rotate previously exposed credentials before production.

## V0.4 — Product pilot
Use existing environment variables. Brand 212, page 1: preview, rollback, then commit only after validation. Normalize categories separately. One page per request; no bulk automation or production orders. Existing SQL functions must be installed. A timeout during commit requires database verification before retry. Syntax checked only; live integration not tested.
