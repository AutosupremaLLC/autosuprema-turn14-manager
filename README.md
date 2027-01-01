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

## V0.5 RC1 — instalación piloto
1. Sin operaciones activas, ejecutar sql/install.sql en Supabase SQL Editor. No modifica filas existentes. Verificar que ambas funciones se crearon.
2. Subir los archivos al repositorio existente conservando las variables de Netlify. No subir credenciales. Desplegar.
3. En Bulk Sync, ejecutar Diagnóstico conexiones y Actualizar. El diagnóstico solo verifica dos sesiones simultáneas, no carreras de escritura.
4. No iniciar catálogo completo todavía. Primero crear una operación single_brand 212, iniciar y verificar el resultado. El piloto escribe staging y conserva historial. No hay limpieza automática.
5. Mantener la pestaña abierta. Cada llamada procesa una página; si se cierra, el checkpoint persiste. Actualizar y reanudar con el botón. Si una llamada falla, actualizar antes de repetir. Los leases vencidos se recuperan al siguiente paso. Tras un error upstream el bucle se detiene; esperar el tiempo indicado por el estado antes de reanudar.
6. No usar importaciones manuales ni otros clientes del API simultáneamente. El ritmo de 1.5 s entre páginas es provisional, no un limitador global ni garantía de cuota. Retry-After se usa hasta 24 h; si supera ese límite no reanudar sin revisión. Marcas vacías no se confirman; se reintentan y pueden terminar failed. No hay worker autónomo ni cancelación en esta RC.
7. Al finalizar, verificar integridad y normalizar categorías manualmente. No publicar ni usar producción.

Validación local: sintaxis JavaScript con node --check. SQL y comportamiento real no ejecutados localmente. Pruebas de carreras create/claim/commit y permisos efectivos pendientes. El tiempo de ejecución de Netlify puede interrumpir una página; no se reintenta un commit incierto automáticamente. El motor original permanece disponible.

## RC2
Actualización de aplicación únicamente. No ejecutar sql/install.sql de nuevo si RC1 está instalado. Diagnóstico visible por acción, validación de respuesta de control, pausa después de la solicitud en curso. Catálogo completo bloqueado.

## RC3 (piloto)
Ejecutar únicamente sql/rc3.sql antes de desplegar. Conserva las operaciones anteriores. Presupuesto compartido por las instancias RC3: separación de reservas de un segundo, ventanas fijas de una hora y 24 horas, bloqueo por HTTP 429. Valores provisionales 300/h y 3000/24h; ajustar MANAGER_API_HOURLY_LIMIT y MANAGER_API_DAILY_LIMIT a los límites reales de la cuenta. No cubre otros clientes ni despliegues anteriores. No ejecutar simultáneamente RC2. Reintentos transitorios mediante cola; 429 requiere reanudar después del plazo. No habilita catálogo completo, marcas vacías ni sesión persistente. SQL y funcionamiento remoto pendientes de prueba. Mantener pestaña abierta.

## RC4
Deploy application files as usual. RC3 SQL must already be installed. No new schema migration. Optional `sql/rc4_diagnostics.sql` is a rollback-only diagnostic, run while all clients are idle; it is not a concurrent stress test. Session opt-in uses a signed Secure HttpOnly SameSite=Strict cookie, 30 days, invalidated by password rotation. Logout clears the browser cookie, not other copies. Rotate previously exposed passwords. ETA is a rough extrapolation by completed brands, including pauses. Full catalog remains blocked; empty pages are rejected until the upstream contract is verified. Category normalization remains manual. Browser must remain open. Local test: `node --test tests/session.test.mjs`. No live deployment or database tests performed here.

## V0.5 Final Candidate
Install sql/final.sql once, then deploy. Keep MANAGER_ENABLE_APPROVED_BULK unset (disabled) until empty-page contract, authorization changes during runs, real concurrent conflicts and recovery are validated. Approved selection uses current staging snapshot, not live authorization; refresh brands first. Existing selected-brand engine can still accept unknown brands, and a brand changing to unknown during a run is not automatically excluded. Do not enable mass import until that is resolved. Diagnostic page 1 is read-only upstream, uses the existing Brand ID field, and returns metadata only. Empty pages still fail closed. Category normalization is explicit after integrity verification, not automatic. Browser must stay open. No production publication. SQL migration not executed locally; JS syntax and existing session test passed.

### V0.6.2
Upgrade from installed V0.6.1: deploy files only; no SQL migration. Missing/null media arrays are retained as received and shown as incomplete, not zero. Malformed item payloads return HTTP 422 and the sample continues, listing incidents at the end of the browser session. Authentication, rate limits and uncertain writes still stop safely when retries are exhausted. MAP margin is illustrative, not a commercial price. No fitment mapping or autonomous worker in this release.

## V0.9.1 CORS
Replace Manager files and redeploy. No SQL or AMS change. OPTIONS is handled before loading API/database code. Check response header X-AMS-Shipping-Version: 0.9.1. If OPTIONS still returns 401 without this header, inspect Netlify site protection or upstream authentication and function logs; do not disable protection indiscriminately. POST still requires Supabase authentication and admin RPC validation.

V0.9.2: shipping diagnostics (structural logs, no credentials or customer address). No SQL changes.

## V0.9.3
Private quote API diagnostics now include sanitized status, title, pointer and detail. No SQL or AMS changes. Quote payload unchanged pending exact upstream error.

## V0.9.4 Shipping
Sandbox only. Corrects physical-store sales source, formats US phone, includes company for store pickup, consolidates item IDs, preserves country PR. One compatibility retry with state PR only for explicit HTTP 400 state rejection; not verified against live API. Retains sanitized upstream error diagnostics. No SQL or AMS changes. No order submission. Local tests: node --test tests/*.test.mjs.

## V0.9.5 Dropship Correction
Deploy Manager only. No SQL or AMS changes. Both Store Pickup and Direct Shipping use recipient.is_shop_address=false on POST /v1/quote, preserving the explicit destination from the existing preparation RPC. Store Pickup retains its internal classification and company name. This addresses the confirmed Invalid shop address response. Sandbox only; no live quote or order submission tested locally.

## V0.9.6
Quote parser accepts omitted shipment fees as zero, rejects malformed fees, logs nested structural diagnostics. No request or SQL changes. Tests use synthetic responses based on documented schema and observed keys; live quote not replayed.

## V1.0 Purchase Management pilot
Adds ams-purchase endpoint for authenticated admin validation of a saved Sandbox purchase using current test pricing and warehouse inventory. No order submission endpoint. Existing shipping and cloud sync unchanged. Requires AMS25_Purchase.sql. No new environment variables. Up to three distinct external items; manufacturer stock excluded. Existing API quote reused with expiration enforced by SQL. Local Node tests only; Supabase/API integration remains unverified.
