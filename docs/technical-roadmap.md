# Leash — Roadmap técnico con checklist

> Orden de ejecución: **especificación → pruebas de viabilidad → contratos → integración → seguridad → frontend → entrega**.

Este documento es la lista operativa de trabajo. Una tarea solo se marca como completada cuando su resultado se puede ejecutar, probar o verificar. No se marcan como completadas funciones que únicamente estén diseñadas o simuladas.

## Hitos obligatorios

Evidencia actual por entorno:

- Local: smart account validada en Soroban nativo y Wasm. El verificador RISC Zero 3.1 (`e71e6620`) acepta la fixture oficial upstream y rechaza alteraciones. Leash genera su propio receipt STARK con journal de 410 bytes.
- Testnet: cuenta y verificador desplegados, verificación Groth16 upstream confirmada, alteración rechazada en simulación y Reflector Pulse XLM/USD consultado con RPC público. La fixture upstream es independiente de la prueba de pago de Leash. [Evidencia](testnet-evidence.md).
- Integración: el buyer construye, prueba, simula y firma la invocación. El seller coteja el reto y el evento de la cuenta antes de entregar el recurso. Las pruebas locales de entrega usan respuestas RPC controladas.
- Dashboard: las vistas de Testnet consultan el contrato, el saldo y los eventos. La wallet de Freighter firma operaciones de owner. Las pruebas locales cubren la construcción de la operación y el envío del sobre, y las pruebas de navegador cubren las vistas de ejemplo.

- [ ] **M0 — Especificación cerrada:** sabemos exactamente qué se probará y qué ejecutará cada contrato.
- [ ] **M1 — Prueba real:** RISC Zero genera una prueba y Soroban la verifica; una modificación es rechazada.
- [x] **M2 — Cuenta segura:** la smart account protege fondos, política, presupuesto, nonces y permisos.
- [ ] **M3 — Vertical slice:** solicitud x402 → prueba → verificación → pago o rechazo en testnet.
- [ ] **M4 — Seguridad demostrable:** tests negativos, integración, recursos y despliegue reproducible.
- [ ] **M5 — Producto presentable:** dashboard conectado a datos y transacciones reales.
- [ ] **M6 — Entrega verificable:** clon limpio, README, contract IDs, hashes, CI y demo.

---

# Fase 0 — Especificación técnica

**Fecha:** 10–13 de diciembre de 2026.  
**Objetivo:** eliminar ambigüedades antes de implementar.

## 0.1 Congelar el alcance técnico

- [ ] Una smart account.
- [ ] Un owner.
- [ ] Un agente autorizado.
- [ ] USDC de Stellar Testnet como único activo del MVP.
- [ ] Una política activa y versionada.
- [ ] Un proveedor x402 de demostración.
- [ ] Una fuente Reflector autorizada.
- [ ] Un circuito de política RISC Zero.
- [ ] Un verificador on-chain.
- [ ] Una interfaz para configurar, ejecutar y auditar la demo.

## 0.2 Definir la política con precisión

- [x] Importe mayor que cero (subconjunto guest).
- [x] Activo igual al activo configurado por el owner (política aportada por el host; fuente on-chain pendiente).
- [x] Destinatario incluido en la allowlist.
- [x] `spent_current_window + amount <= daily_limit` (subconjunto guest; falta fuente on-chain).
- [ ] Límite diario inicial de demo: `50 USDC`.
- [ ] Lectura de Reflector dentro de la antigüedad máxima permitida.
- [x] Variación máxima expresada en basis points: `1000 bps = 10 %` (subconjunto guest).
- [x] Definir la referencia exacta para calcular la caída.
- [ ] Impedir que el agente proporcione una referencia no autorizada.
- [x] Nonce único por agente y operación (witness del guest; registro on-chain pendiente).
- [x] Deadline explícito para cada solicitud (validado en el guest; consumo on-chain pendiente).
- [x] Ventana diaria calculada de forma determinista a partir del ledger timestamp aportado al guest.
- [ ] Estado de pausa y revocación comprobado on-chain.

### Decisión pendiente que debe quedar resuelta

- [ ] Documentar si la caída se calcula contra una referencia fijada en la política, una referencia almacenada on-chain o una ventana soportada directamente por Reflector.
- [ ] No implementar una pseudoventana histórica usando valores arbitrarios del agente.

## 0.3 Definir estructuras compartidas

- [x] `Policy` (Rust core).
- [x] `PolicyVersion` como campo `u64` versionado.
- [x] `PaymentIntent`.
- [x] `OracleSnapshot`.
- [x] `ProofJournal` v1.
- [x] `SpendingWindow` como `u64` derivado del ledger timestamp.
- [ ] `PaymentRecord`.
- [x] Errores compartidos (`PolicyError`).
- [ ] Eventos de contrato.

## 0.4 Definir el `ProofJournal`

- [x] Dominio y versión de codificación.
- [x] Network passphrase o identificador de red equivalente.
- [x] Smart account.
- [x] Agente.
- [x] Activo.
- [x] Destinatario.
- [x] Importe.
- [x] Identificador del reto x402.
- [x] Hash y versión de la política.
- [x] Ventana de gasto y gasto anterior.
- [x] Precio, referencia y timestamp del snapshot de oráculo (fuente Reflector on-chain pendiente).
- [x] Nonce.
- [x] Deadline.
- [x] Identificador único de acción.
- [x] Codificación determinista documentada (410 bytes).
- [x] Tests de serialización y desserialización.

## 0.5 Definir límites de responsabilidad

### RISC Zero guest

- [x] Evalúa reglas deterministas.
- [ ] Usa datos privados cuando sea necesario.
- [x] Publica únicamente el journal requerido.
- [x] No se responsabiliza del estado mutable posterior a la generación.

### Verificador

- [ ] Comprueba criptográficamente el receipt.
- [ ] Comprueba el `IMAGE_ID` autorizado.
- [ ] Reconstruye o valida correctamente el receipt claim.
- [ ] No contiene lógica financiera innecesaria.

### Smart account / Policy Engine

- [ ] Comprueba que el statement probado corresponde al pago.
- [ ] Consulta el estado actual.
- [ ] Rechaza nonces usados y pruebas expiradas.
- [ ] Aplica pausa, revocación y política vigente.
- [ ] Actualiza presupuesto y ejecuta el pago atómicamente.

## 0.6 Documentación que debe quedar creada

- [ ] `docs/architecture.md`.
- [ ] `docs/threat-model.md`.
- [ ] `docs/contracts.md`.
- [ ] `docs/proof-journal.md`.
- [ ] `docs/demo.md`.

### Criterio de salida de Fase 0

- [ ] Dos personas pueden seguir el mismo diagrama y explicar qué garantiza cada componente.
- [ ] No quedan expresiones ambiguas como «precio válido» o «caída del 10 %» sin definición.
- [ ] La política y el journal tienen campos y tipos concretos.

---

# Fase 1 — Infraestructura y pruebas de viabilidad

**Fecha:** 14–16 de diciembre de 2026.  
**Objetivo:** resolver primero los dos riesgos que pueden cambiar la arquitectura.

## 1.1 Crear el monorepo

- [x] Inicializar workspace.
- [x] Crear `apps/web`.
- [x] Crear `services/agent`.
- [x] Crear `contracts/leash-account`.
- [x] Crear `contracts/risc0-verifier`.
- [x] Crear `circuits/policy-guest`.
- [x] Crear `scripts`.
- [x] Crear `.env.example` sin secretos.
- [x] Añadir `.gitignore`.
- [x] Añadir licencia open source.
- [x] Configurar formato y lint.
- [x] Configurar GitHub Actions básico.

## 1.2 Spike A — RISC Zero a Soroban

- [x] Confirmar versión de protocolo de testnet.
- [x] Confirmar soporte de Soroban SDK para BN254.
- [x] Crear el guest Rust con evaluación de política y Proof Journal v1.
- [x] Generar un receipt RISC Zero STARK local del guest de Leash.
- [ ] Producir el wrapping STARK → Groth16.
- [ ] Extraer seal, claim y public inputs.
- [x] Implementar o adaptar el verificador BN254.
- [x] Validar el `IMAGE_ID` en el host off-chain (falta integración on-chain).
- [x] Rechazar un seal manipulado.
- [x] Rechazar un journal manipulado.
- [x] Rechazar una prueba generada para otro programa.
- [x] Medir tamaño del proof.
- [ ] Medir CPU, memoria y footprint mediante simulación.
- [x] Documentar versiones exactas del toolchain.
- [ ] Crear un script reproducible para generar fixtures de prueba.

### Bloqueo crítico A

No continuar con la integración completa hasta conseguir:

- [ ] Prueba válida aceptada on-chain.
- [ ] Prueba alterada rechazada on-chain.
- [ ] Recursos dentro de los límites de la red objetivo.

## 1.3 Spike B — Compatibilidad x402 y smart account

- [x] Crear API que devuelva `402 Payment Required` (x402 v2 local con facilitador testnet real).
- [x] Configurar un facilitador de testnet (`x402.org`, v2/`exact`, `/supported` ejecutado).
- [ ] Configurar payer y recipient con USDC (Friendbot y trustlines ejecutados; balance USDC pendiente del Captcha manual de Circle).
- [ ] Ejecutar un pago x402 básico sin Leash para entender el recorrido (intento bloqueado por balance USDC insuficiente; no hubo settlement).
- [ ] Inspeccionar payload, reto, autorización y settlement (payload/reto/autorización y verify inválido inspeccionados; settlement real pendiente).
- [ ] Comprobar si el facilitador admite el tipo de payer/autorización necesario (SDK inspeccionado; contract payer alojado no probado).
- [x] Identificar dónde debe participar la smart account o el router de Leash (propuesta `__check_auth` en cuenta `C...`; compatibilidad end-to-end pendiente).
- [x] Vincular el reto x402 al `PaymentIntent` (hash canónico compartido Rust/TypeScript y journal v1; integración con settlement pendiente).
- [x] Impedir que el agente cambie importe, activo o destinatario tras recibir el reto (validación seller y tests de mutación; integración agente pendiente).

### Bloqueo crítico B

- [ ] Existe un recorrido técnico real para que Leash controle el pago x402.
- [ ] Si el facilitador impide esa integración, se documenta la limitación y se adopta una alternativa verificable sin presentarla como algo que no es.

## 1.4 Spike C — Reflector

- [x] Identificar el contrato Reflector exacto de testnet.
- [x] Confirmar método, parámetros y respuesta.
- [x] Confirmar decimals del precio.
- [x] Confirmar timestamp.
- [x] Confirmar identificador del activo.
- [ ] Consultar el precio desde un contrato de prueba.
- [ ] Rechazar precio cero o negativo.
- [ ] Rechazar timestamp obsoleto.
- [ ] Aplicar aritmética sin errores de escala.
- [ ] Guardar dirección y configuración en `.env.example` sin claves.

### Criterio de salida de Fase 1

- [ ] Los tres spikes tienen resultados reproducibles.
- [ ] Las decisiones de arquitectura quedan actualizadas en `docs/architecture.md`.
- [ ] No se construye una UI que dependa de supuestos técnicos sin verificar.

---

# Fase 2 — Smart account y política on-chain

**Fecha:** 17–19 de diciembre de 2026.  
**Objetivo:** proteger fondos y estado antes de conectar al agente. El estado de esta fase corresponde a la implementación local. La verificación Groth16 del guest, la lectura de Reflector y el settlement del seller se validarán en Testnet.

## 2.1 Inicialización y configuración

- [x] Usar `__constructor` o proteger `initialize` contra repetición.
- [x] Almacenar owner.
- [x] Almacenar agente.
- [x] Almacenar verificador.
- [x] Almacenar token autorizado.
- [x] Almacenar oráculo autorizado.
- [x] Almacenar política inicial.
- [x] Impedir configuración con direcciones o límites inválidos.

## 2.2 Autorización administrativa

- [x] `owner.require_auth()` en cambios de política.
- [x] Autorización en pausa y reactivación.
- [x] Autorización en revocación.
- [x] Autorización en retirada del owner.
- [x] Autorización en alta y baja de delegados.
- [x] Owner cargado desde storage.
- [x] No aceptar autoridad mediante un argumento arbitrario.
- [x] Tests del árbol de autorización exacto y de la firma Ed25519 del agente.

## 2.3 Delegated auth

- [x] Usar `execute_payment` con autorización explícita de la dirección del agente registrado.
- [x] Registrar delegados antes de aceptar su autorización.
- [x] Vincular la autorización del agente a la solicitud, el intent y el hash del journal.
- [x] Limitar funciones y parámetros disponibles para el agente.
- [x] Revocar acceso sin necesidad de rotar los fondos.

## 2.4 Storage

- [x] Definir enum tipado `DataKey`.
- [x] Configuración global en instance storage.
- [x] Política y versiones en persistent storage.
- [x] Presupuesto por agente y ventana.
- [x] Nonces con protección explícita contra replay.
- [x] Registro de solicitudes procesadas.
- [x] TTL revisado para cada tipo de entrada.
- [x] Ningún permiso depende únicamente de que un TTL expire.

## 2.5 Política

- [x] Guardar hash y versión.
- [x] Actualizar política creando una nueva versión.
- [x] Rechazar pruebas de versiones antiguas.
- [x] Guardar límite diario.
- [x] Guardar activo permitido.
- [x] Guardar destinatarios permitidos.
- [x] Guardar regla de oráculo.
- [x] Guardar antigüedad máxima.
- [x] Guardar estado activo/inactivo.

## 2.6 Ejecución de pago

- [x] Comprobar que la cuenta no está pausada.
- [x] Comprobar que el agente no está revocado.
- [x] Comprobar deadline.
- [x] Comprobar nonce no utilizado.
- [x] Comprobar política y versión.
- [x] Comprobar activo e importe.
- [x] Comprobar destinatario.
- [x] Comprobar reto x402.
- [x] Consultar `lastprice` y validar el snapshot con un doble Soroban. Prueba con Reflector en Testnet pendiente.
- [x] Obtener gasto actual.
- [x] Comprobar límite con aritmética `checked_*`.
- [x] Verificar prueba y journal.
- [x] Consumir nonce.
- [x] Actualizar gasto.
- [x] Ejecutar transferencia o pago.
- [x] Emitir evento.
- [x] Garantizar atomicidad si cualquier paso falla.

## 2.7 Errores y eventos

- [x] `Paused`.
- [x] `AgentRevoked`.
- [x] `Expired`.
- [x] `NonceUsed`.
- [x] `InvalidPolicy`.
- [x] `PolicyVersionMismatch`.
- [x] `InvalidAsset`.
- [x] `InvalidRecipient`.
- [x] `InvalidAmount`.
- [x] `LimitExceeded`.
- [x] `StaleOracle`.
- [x] `InvalidOraclePrice`.
- [x] `PriceDropExceeded`.
- [x] `InvalidProof`.
- [x] `Unauthorized`.
- [x] Emitir `PolicyUpdated`, `Paused`, `Unpaused`, `AgentRevoked`, `ProofVerified`, `PaymentExecuted` y `NonceConsumed`. Los rechazos se consultan en el resultado de la invocación.

### Criterio de salida de Fase 2

- [x] Nadie puede retirar fondos sin la autorización correspondiente.
- [x] El agente no tiene una ruta alternativa para mover fondos.
- [x] Los pagos inválidos fallan sin modificar presupuesto ni consumir fondos.
- [x] Los tests unitarios críticos pasan.

---

# Fase 3 — Circuito de política y agente

**Fecha:** 18–20 de diciembre de 2026, en paralelo con el final de la Fase 2.  
**Objetivo:** probar la política exacta y automatizar el recorrido.

## 3.1 Guest RISC Zero

- [x] Leer `PaymentIntent` de forma determinista.
- [x] Leer política y datos necesarios.
- [x] Validar importe.
- [x] Validar activo.
- [x] Validar pertenencia del destinatario.
- [x] Validar gasto y límite (estado on-chain pendiente).
- [x] Validar snapshot y regla de precio (frescura y reloj implementados; fuente Reflector on-chain pendiente).
- [x] Validar nonce y deadline incluidos.
- [x] Publicar el journal completo v1 (410 bytes).
- [x] No publicar secretos de la política accidentalmente.
- [x] Añadir tests del guest con casos límite.
- [ ] Fijar y registrar el `IMAGE_ID` usado en despliegue.

## 3.2 Servicio prover

- [x] Endpoint o comando para generar prueba.
- [ ] Validación de entrada antes de iniciar el trabajo costoso.
- [ ] Estado `pending / proving / completed / failed`.
- [ ] Manejo de errores y timeout.
- [ ] Cache identificada honestamente si se utiliza.
- [ ] No reutilizar una prueba con otro nonce o pago.
- [ ] Guardar evidencias necesarias para depuración.
- [ ] No guardar secretos en logs.

## 3.3 Agente

- [ ] Solicitar el recurso de la API.
- [ ] Procesar `402 Payment Required`.
- [ ] Construir `PaymentIntent` desde el reto.
- [ ] Obtener política y estado actual.
- [ ] Obtener snapshot de Reflector.
- [ ] Solicitar prueba.
- [ ] Construir transacción.
- [ ] Simular antes de enviar.
- [ ] Firmar únicamente con los permisos delegados.
- [ ] Enviar y confirmar transacción.
- [ ] Reintentar la entrega del recurso x402 con el comprobante correcto.
- [ ] Guardar transaction hash y resultado.
- [x] No incluir secret keys en el frontend.

### Criterio de salida de Fase 3

- [ ] Un comando ejecuta todo el recorrido sin pasos manuales ocultos.
- [ ] El agente no puede cambiar el pago después de probarlo.
- [ ] El contenido x402 se obtiene tras el settlement válido.

---

# Fase 4 — Vertical slice en Stellar Testnet

**Fecha:** 20 de diciembre de 2026.  
**Objetivo:** demostrar el producto mínimo completo.

- [x] Desplegar verificador.
- [x] Desplegar smart account.
- [x] Configurar owner, agente y política.
- [ ] Financiar cuentas de testnet.
- [ ] Configurar USDC y trustlines necesarias.
- [ ] Desplegar o configurar API x402.
- [ ] Ejecutar pago válido.
- [ ] Obtener contenido pagado.
- [ ] Ejecutar pago a proveedor no autorizado.
- [ ] Ejecutar pago por encima del límite.
- [ ] Intentar replay del primer pago.
- [ ] Ejecutar escenario de precio no válido.
- [ ] Pausar al agente y comprobar bloqueo.
- [ ] Revocar al agente y comprobar bloqueo.
- [x] Guardar contract IDs.
- [ ] Guardar transaction hashes.
- [x] Guardar ledger y red.
- [ ] Documentar cualquier paso manual.

### Hito no negociable

- [ ] Existe al menos una transacción real de pago autorizado por Leash.
- [ ] Existen rechazos verificables, no solo mensajes del backend.
- [ ] El recorrido se puede repetir con scripts.

---

# Fase 5 — Seguridad y calidad

**Fecha:** 21–24 de diciembre de 2026, antes del pulido visual final.  
**Objetivo:** cerrar las rutas de ataque y hacer el proyecto reproducible.

## 5.1 Tests unitarios de seguridad

- [ ] Prueba corrupta.
- [ ] Seal corrupto.
- [ ] Journal alterado.
- [ ] `IMAGE_ID` incorrecto.
- [ ] Importe alterado.
- [ ] Destinatario alterado.
- [ ] Activo alterado.
- [ ] Reto x402 alterado.
- [ ] Política antigua.
- [ ] Nonce repetido.
- [ ] Deadline expirado.
- [ ] Estado anterior reutilizado para gastar de más.
- [ ] Dos pagos en el límite exacto.
- [ ] Un stroop/unidad mínima por encima del límite.
- [ ] Cambio de ventana diaria.
- [ ] Precio obsoleto.
- [x] Precio cero o negativo (subconjunto guest).
- [x] Caída exactamente en el umbral (subconjunto guest).
- [x] Caída una unidad por encima del umbral (subconjunto guest).
- [x] Overflow aritmético del subconjunto guest (integración on-chain pendiente).
- [ ] Underflow en la integración on-chain.
- [ ] Owner falso.
- [ ] Delegado no registrado.
- [ ] Cuenta pausada.
- [ ] Agente revocado.
- [ ] Reinicialización.
- [ ] Token o contrato externo no autorizado.

## 5.2 Integración y robustez

- [ ] Tests en Stellar Quickstart/local.
- [ ] Tests con WASM reales de dependencias.
- [ ] Tests TypeScript de simulate → assemble → sign → send → poll.
- [x] Fallo del token.
- [x] Fallo del facilitador.
- [ ] Timeout del prover.
- [ ] Reorg o retraso de confirmación tratado sin duplicar pagos.
- [ ] Reintentos idempotentes.
- [ ] Fuzzing de entradas críticas.
- [ ] Tests de eventos.
- [ ] Tests de TTL y restauración cuando aplique.

## 5.3 Recursos y build

- [ ] Simular pruebas con tamaño realista.
- [ ] Revisar límites de CPU y memoria.
- [ ] Revisar footprint.
- [ ] Revisar número de entradas storage.
- [ ] Acotar loops y colecciones.
- [x] Compilar para `wasm32v1-none`.
- [x] Comprobar tamaño del WASM.
- [x] Activar overflow checks en release.
- [x] Fijar versiones del toolchain.
- [x] Publicar hash del WASM desplegado.

## 5.4 CI

- [ ] `cargo fmt --check`.
- [ ] `cargo clippy` sin warnings críticos.
- [ ] Tests Rust.
- [x] Tests TypeScript.
- [ ] Lint frontend y servicios.
- [ ] Build de contratos.
- [ ] Build del guest.
- [ ] Escaneo de secretos.
- [ ] No ejecutar faucets o despliegues con secretos en PRs públicos.

### Criterio de salida de Fase 5

- [ ] CI verde en la rama principal.
- [ ] Todos los ataques del threat model tienen mitigación y test.
- [ ] El deployment es repetible.
- [ ] No se afirma que el contrato está auditado.

---

# Fase 6 — Frontend conectado al sistema real

**Fecha:** 22–26 de diciembre de 2026, después del vertical slice.  
**Objetivo:** presentar el sistema sin inventar estados.

El [dashboard](../apps/web/README.md) implementa las pantallas del diseño con datos de ejemplo y un modo separado de lecturas de Testnet. La validación real de la firma del owner y la demostración en vivo requieren el contrato desplegado.

## 6.1 Base visual

- [x] Implementar layout oscuro.
- [ ] Añadir resplandor ambiental sutil.
- [x] Configurar tipografía.
- [x] Configurar colores semánticos.
- [x] Crear sidebar y header.
- [ ] Asegurar contraste y responsive.
- [x] Crear estados loading, empty y error.

## 6.2 Pantallas por prioridad

- [ ] `/demo` — recorrido para jueces.
- [ ] `/` — overview con datos reales.
- [ ] `/agents/[agentId]` — estado, presupuesto y controles.
- [ ] `/policies/new` — policy builder.
- [ ] `/payments` — historial.
- [ ] `/payments/[paymentId]` — journal, reglas, proof y hash.
- [ ] `/policies` — listado.
- [ ] `/policies/[policyId]` — versiones.
- [ ] `/agents` — listado aunque el MVP tenga un agente.
- [ ] `/settings` — red, contratos y versión.

## 6.3 Integración

- [ ] Conexión de wallet real.
- [x] Modo read-only explícito sin wallet.
- [x] Lectura de balance desde Stellar.
- [x] Lectura de política y gasto.
- [ ] Firma owner para cambios administrativos.
- [ ] Creación de solicitud de demo.
- [ ] Estado real de generación de prueba.
- [ ] Estado real de envío y confirmación.
- [x] Links al explorer con red correcta.
- [x] Ningún botón administrativo simula una transacción.

### Criterio de salida de Fase 6

- [ ] La demo muestra los mismos resultados que los contratos y el explorer.
- [ ] Los errores son comprensibles.
- [ ] Los rechazos explican la regla que falló.
- [ ] La aplicación funciona en una ventana de presentación y en móvil como read-only básico.

---

# Fase 7 — Entrega

**Fecha:** 27–29 de diciembre de 2026.  
**Objetivo:** que un juez pueda comprobar todo sin ayuda.

## 7.1 Reproducibilidad

- [ ] Clonar el repositorio en una carpeta limpia.
- [ ] Instalar siguiendo únicamente el README.
- [ ] Copiar `.env.example`.
- [ ] Ejecutar setup de testnet.
- [ ] Ejecutar `pnpm demo` o el comando final documentado.
- [ ] Repetir pago válido y bloqueado.
- [ ] Probar en otro ordenador si es posible.
- [ ] Eliminar pasos manuales no documentados.

## 7.2 README final

- [ ] Explicación breve del producto.
- [ ] Diagrama actualizado.
- [ ] Versiones y requisitos.
- [ ] Variables de entorno.
- [ ] Instrucciones de faucets.
- [ ] Comando de demo.
- [ ] Contract IDs.
- [ ] Transaction hashes.
- [ ] Enlace desplegado.
- [ ] Componentes simulados o pendientes explícitos.
- [ ] Limitaciones conocidas.
- [ ] Licencia.

## 7.3 Release

- [ ] Build reproducible.
- [ ] Metadata de source repository en el WASM.
- [ ] Release tag.
- [ ] WASM adjunto.
- [ ] Build attestation si el workflow está disponible y revisado.
- [ ] Hash del artefacto publicado.
- [x] El WASM desplegado coincide con el artefacto publicado.

## 7.4 Presentación

- [ ] Vídeo de 2–3 minutos.
- [ ] Problema explicado en los primeros 15 segundos.
- [ ] Pago válido.
- [ ] Pago bloqueado.
- [ ] Replay bloqueado.
- [ ] Evidencia on-chain.
- [ ] Explicación del valor empresarial.
- [ ] Submission en DoraHacks antes del cierre.

---

# Backlog solo si sobra tiempo

Estas tareas no deben retrasar los hitos obligatorios:

- [ ] Varias plantillas de políticas.
- [ ] Más de un agente.
- [ ] Límites semanales o mensuales.
- [ ] Políticas privadas con commitments adicionales.
- [ ] Recuperación o multisig.
- [ ] Analítica avanzada.
- [ ] MPP además de x402.
- [ ] Mainnet.
- [ ] Auditoría externa.

---

# Orden diario recomendado

1. Contratos y primitivas criptográficas.
2. Integración real x402 y Reflector.
3. Tests negativos y seguridad.
4. Scripts de despliegue y reproducción.
5. Agente y servicios.
6. Frontend.
7. Vídeo y pulido.

> **Regla del proyecto:** ninguna mejora visual puede ocultar o retrasar una parte técnica esencial que todavía no funciona.
