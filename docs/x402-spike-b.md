# Spike B — x402 en Stellar Testnet

## Alcance y fuentes consultadas

Se consultaron Raven (`skills.stellar-dev.agentic-payments`, commit indicado por Raven `40801dbb526ba3f53faa5fc73daef5efc9ce9f9e`) y las fuentes primarias actuales:

- [x402: HTTP 402](https://docs.x402.org/core-concepts/http-402): headers v2 `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`.
- [x402: sellers](https://docs.x402.org/getting-started/quickstart-for-sellers) y [buyers](https://docs.x402.org/getting-started/quickstart-for-buyers).
- [x402: redes y tokens](https://docs.x402.org/core-concepts/network-and-token-support): `stellar:testnet`, USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, 7 decimales, transferencia SEP-41.
- [Stellar: x402](https://developers.stellar.org/docs/build/agentic-payments/x402): firma de auth entries, issuer clásico `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` y facilitadores.
- Código instalado de `@x402/stellar@2.34.0`, especialmente `exact/client`, `exact/server`, `exact/facilitator` y `signer`.

TypeScript es la opción del ecosistema actual para Stellar x402. El seller nuevo está aislado en `services/seller`; `services/agent` y el journal v0 no fueron modificados.

## Configuración exacta

| Componente | Valor |
|---|---|
| Protocolo | x402 v2, `exact` |
| SDK | `@x402/core`, `@x402/fetch`, `@x402/stellar` 2.34.0 |
| Stellar SDK | 17.5.0 |
| Runtime ejecutado | Node.js 24.24.0 (`.nvmrc` fija `24`; `npm run check` = 21/21 y `npm audit` = 0 con esa versión) |
| Facilitador | `https://x402.org/facilitator` |
| Endpoints | `/supported`, `/verify`, `/settle` |
| Auth del facilitador | ninguna |
| RPC | `https://soroban-testnet.stellar.org` |
| Horizon | `https://horizon-testnet.stellar.org` |
| Friendbot | `https://friendbot.stellar.org/?addr=G...` |
| Circle faucet | `https://faucet.circle.com/` — Captcha manual |

El `/supported` real anuncia `{x402Version:2, scheme:"exact", network:"stellar:testnet", extra:{areFeesSponsored:true}}` y dos signers Stellar. No anuncia una capability específica para contract payer.

## Recorrido implementado

1. `GET /api/market/market-data` sin pago devuelve HTTP **402** y un `PaymentRequired` v2 en body y header Base64.
2. El reto contiene `network`, `scheme`, `asset`, `amount`, `payTo`, `maxTimeoutSeconds`, `resource` y los campos Leash `identifier`, `expiration`, `hash` en `extra`.
3. Al recibir `PAYMENT-SIGNATURE`, el seller decodifica `PaymentPayload`, busca el identificador y valida hash, correspondencia completa, vigencia y replay local **antes** del facilitador.
4. Llama a `verifyPayment`; un `isValid:false` no llega a settle.
5. Llama a `settlePayment`; el contenido queda retenido salvo `success:true`, hash de transacción no vacío y `network === "stellar:testnet"`.
6. El `200` incluye `PAYMENT-RESPONSE`. Un fallo de verify/settle o del facilitador no entrega `data`.

El recurso devuelto es un valor fijo de demostración; no pretende ser un precio de Reflector.

## `x402_challenge_hash`

Codificación: UTF-8 de `leash:x402-challenge:v1\0` seguido de JSON canónico con claves ordenadas y SHA-256 hexadecimal. Objeto comprometido, con nombres normativos del hash:

```text
{network, scheme, asset, amount, payTo, resource, identifier, expiration}
```

`resource` es `PaymentRequired.resource.url`; `identifier` y `expiration` se leen de `accepts[0].extra.leashChallengeId` y `leashExpiresAt`. El hash resultante viaja en `extra.leashChallengeHash` y también como `x402ChallengeHash` en el body 402/200 para observabilidad. La validación además exige igualdad exacta de todos los payment requirements para cubrir `maxTimeoutSeconds` y metadata no incluidos en el esquema v1 del hash.

Hay tests de mutación individual de los ocho campos, reto distinto, hash incorrecto, expiración exacta y timeout alterado. **Este compromiso todavía no se añadió al journal v0 ni a un `PaymentIntent` Rust.**

## Firma/autorización y punto de control de Leash

Evidencia del SDK 2.34.0:

- El buyer construye una única llamada `transfer(from, payTo, amount)` al SAC.
- El cliente calcula `maxLedger` a partir de `maxTimeoutSeconds` y firma **auth entries**, no el envelope completo.
- `createEd25519Signer` usa una clave clásica `S...`; no es el signer que deberá usar la smart account.
- `ClientStellarSigner` admite `address` `G...` o `C...`, `signAuthEntry` y un `authorizeEntry` opcional para cuentas contrato.
- El verificador upstream comprueba contrato, función, from/to/amount, evento de transferencia, expiración, firma del payer y ausencia de otros signers. Rechaza `auth.rootInvocation.subInvocations.length > 0`.
- El facilitador reconstruye/firma el envelope con su cuenta, patrocina fees, envía por RPC y espera confirmación.

**Punto de control propuesto, no validado end-to-end:** una cuenta contrato `C...` que custodie USDC deberá firmar la auth entry de la transferencia SAC directa mediante su mecanismo `__check_auth`; allí Leash deberá comprobar política, proof/journal, nonce, deadline y `x402_challenge_hash` antes de aceptar. Un router intermedio que produzca subinvocaciones no coincide con la validación upstream inspeccionada. Todavía no existe ese signer ni esa smart account en este incremento.

**No se afirma compatibilidad del facilitador alojado con smart/contract payer.** El tipo del cliente y el verificador upstream aceptan direcciones contrato estructuralmente, pero `/supported` no lo declara y no se ejecutó un pago `C...`. Hace falta una prueba real con la smart account y el servicio alojado.

## Setup automatizado y acción manual

`npm run setup:testnet` genera/cl conserva las claves en `services/seller/.env` (0600, gitignored), financia payer y recipient con Friendbot y crea las trustlines USDC de ambos. En la ejecución realizada, las cuentas quedaron creadas y las trustlines confirmadas. Las claves secretas no se incluyen en esta documentación ni en fixtures.

Para el pago real falta esta acción manual:

1. Ejecutar `cd services/seller && npm run setup:testnet`.
2. Copiar la dirección pública impresa como `payer: G...`.
3. En <https://faucet.circle.com/>, elegir **Stellar testnet**, pegar el payer, completar Captcha y solicitar USDC.
4. Con `npm start` activo, ejecutar `npm run buyer:testnet`.
5. Conservar como evidencia el HTTP 200, `PAYMENT-RESPONSE` y transaction hash. No llamar pago a un 402, verify válido o simulación.

## Evidencia ejecutada y bloqueo actual

- `GET /supported` real: Stellar testnet v2/exact confirmado.
- Seller real con configuración testnet: HTTP 402, header presente, `areFeesSponsored:true`, USDC/amount/payTo/resource/id/expiration/hash presentes y `data` ausente.
- Friendbot y trustlines: ejecutados con éxito para payer y recipient.
- Buyer clásico real sin Leash: llegó a construcción del payload y falló por balance USDC insuficiente (`HostError: Error(Contract, #10)`). El Captcha de Circle sigue siendo la acción manual pendiente.
- `/verify` real con una transacción deliberadamente inválida: HTTP 200, `{"isValid":false,"invalidReason":"invalid_exact_stellar_payload_malformed"}`. No se llamó a `/settle`.
- **No ocurrió settlement on-chain y no se obtuvo el recurso pagado.** Los éxitos de settlement de los tests locales son exclusivamente dobles de frontera y están etiquetados así.

## Limitaciones operativas

- Retos en memoria, un solo proceso; no hay persistencia, recuperación tras reinicio ni coordinación distribuida.
- Expiración Leash usa Unix seconds; la validez criptográfica de la auth entry además depende de ledger y `maxTimeoutSeconds`.
- El comprador clásico usa una clave con fondos fuera de Leash solo para el spike básico; no es la arquitectura final ni una ruta autorizada para el agente.
- No hay despliegue, mainnet, Docker, frontend, contrato nuevo ni integración con journal v0.
