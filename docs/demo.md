# Leash — Especificación de la demo técnica

## Objetivo

Demostrar con transacciones reales de Stellar Testnet que un agente puede completar un pago x402 autorizado y que la smart account impide operaciones fuera de la política, incluso si dispone de una prueba previamente válida.

## Preparación

- Owner y smart account desplegados.
- Agente delegado registrado.
- Política v1 activa.
- USDC disponible.
- Proveedor aprobado y API x402 funcionando.
- Reflector configurado.
- Guest y `IMAGE_ID` desplegados/registrados.
- Scripts de setup y reset documentados.

## Escenario 1 — Pago válido

1. El owner muestra la política de 50 USDC/día.
2. El agente solicita el recurso.
3. La API devuelve `402 Payment Required`.
4. El agente construye el intent y genera la prueba.
5. La smart account verifica y ejecuta.
6. El agente obtiene el recurso pagado.
7. La interfaz muestra transaction hash, nuevo gasto y journal.

**Resultado esperado:** pago confirmado y contenido entregado.

## Escenario 2 — Proveedor no autorizado

El agente modifica el destinatario o utiliza un reto de otro proveedor.

**Resultado esperado:** rechazo por destinatario/reto no autorizado; sin pago y sin débito de presupuesto.

## Escenario 3 — Límite excedido

Se solicita un importe que hace que `spent_before + amount > daily_limit`.

**Resultado esperado:** `LimitExceeded`; sin pago.

## Escenario 4 — Precio fuera de política

Se utiliza una lectura autorizada cuyo precio está por debajo del umbral respecto a la referencia owner-signed.

**Resultado esperado:** `PriceConditionFailed`; sin pago.

## Escenario 5 — Replay

Se reutiliza el proof, nonce y reto del escenario válido.

**Resultado esperado:** `NonceUsed`, `DuplicateRequest` o rechazo del reto; nunca un segundo pago.

## Escenario 6 — Pausa y revocación

1. El owner pausa la cuenta.
2. Una nueva solicitud válida es bloqueada.
3. El owner reanuda y revoca al agente.
4. El agente vuelve a intentarlo.
5. El owner demuestra que conserva control de los fondos.

## Reglas de honestidad de la demo

- No mostrar una animación como si fuera generación de prueba real.
- Identificar cualquier prueba precomputada.
- No presentar un pago token genérico como x402 si el settlement x402 no está integrado.
- No ocultar pasos manuales.
- Enlazar transacciones y contratos reales.
- Mostrar los fallos sin editar sus mensajes para aparentar otra validación.

## Evidencias finales

- [ ] Contract IDs.
- [ ] WASM hashes.
- [ ] Hash del pago válido.
- [ ] Evidencias de los rechazos.
- [ ] Política y versión.
- [ ] `IMAGE_ID`.
- [ ] Comando para repetir la demo.
- [ ] Limitaciones conocidas.

## Comprobar el entorno

Usa los [scripts de Testnet](../scripts/README.md) para verificar la cuenta
pagadora, el feed Reflector y los artefactos. Si el saldo de USDC de la cuenta
pagadora es cero, el faucet de Circle requiere completar el CAPTCHA manual.
Tras el despliegue, la smart account debe recibir USDC antes del primer pago.

Ejecuta el seller y el buyer siguiendo su [configuración de Testnet](../services/seller/README.md).
El JSON `delivered` del buyer identifica el hash y ledger del pago
confirmado y la entrega del recurso contra ese recibo. Conserva también las
respuestas RPC de los rechazos. El [dashboard de Testnet](../apps/web/README.md)
consulta el contrato y muestra sus eventos confirmados.

## Public demo

The [VM deployment runbook](../deploy/README.md) covers HTTPS, public services,
the smoke check and the operator's first real payment, including the evidence
required before calling it complete.
