# Leash x402 seller — Spike B

API TypeScript independiente de `services/agent` (Rust). Implementa x402 **v2**, esquema `exact`, USDC en Stellar Testnet y el facilitador público de testnet. No integra fondos con Leash ni con el journal v0.

## Versiones fijadas

- Node.js 24 (`>=24`; la ejecución de este spike usó 24.24.0).
- `@x402/core`, `@x402/fetch`, `@x402/stellar`: **2.34.0**.
- `@stellar/stellar-sdk`: **17.5.0**.
- Express: **5.3.0**.
- Facilitador: `https://x402.org/facilitator` (`/supported`, `/verify`, `/settle`). Sin API key; solo testnet.

Las versiones completas y transitivas están en `package-lock.json`.

## Comprobaciones locales

```bash
cd services/seller
npm ci
npm run check
npm run facilitator:supported
```

Los tests HTTP locales inyectan una frontera de facilitador para comprobar control de flujo. **Ese doble no es settlement on-chain ni evidencia de pago.** El script `facilitator:supported` sí consulta el servicio real.

## Setup testnet

Copiar los placeholders públicos necesarios desde la raíz `.env.example` o ejecutar directamente:

```bash
cd services/seller
npm run setup:testnet
```

El script crea `services/seller/.env` con modo `0600`, genera payer/recipient si no existen, usa Friendbot para XLM y crea las trustlines USDC de ambas cuentas. Las claves solo se escriben en ese archivo gitignored; no se imprimen. La reejecución conserva las claves y evita duplicar trustlines.

### Acción manual obligatoria para USDC

1. Leer la dirección pública `payer: G...` que imprime el setup (no es un secreto).
2. Abrir <https://faucet.circle.com/>.
3. Seleccionar **Stellar testnet**, pegar esa dirección y completar el **Captcha**.
4. Solicitar USDC y esperar confirmación. No existe automatización del Captcha en este repositorio.
5. Arrancar el seller y ejecutar el comprador clásico sin Leash:

```bash
npm start
# en otra terminal, con Node >=24 en PATH:
npm run buyer:testnet
```

`buyer:testnet` usa `STELLAR_PRIVATE_KEY` únicamente en el proceso local y no imprime el payload firmado. Un HTTP 200 con `PAYMENT-RESPONSE.success=true` y hash de transacción es la evidencia requerida de settlement; un `402` o una excepción no lo es.

## Reto vinculado

El header estándar es `PAYMENT-REQUIRED`; el pago vuelve en `PAYMENT-SIGNATURE` y el resultado en `PAYMENT-RESPONSE`. Cada reto tiene en `accepts[0].extra`:

- `leashChallengeId`: UUID por emisión.
- `leashExpiresAt`: Unix seconds; se rechaza en `now >= expiration`.
- `leashChallengeHash`: SHA-256 hexadecimal de `leash:x402-challenge:v1\0` seguido del JSON canónico (claves ordenadas) de `network`, `scheme`, `asset`, `amount`, `payTo`, `resource`, `identifier`, `expiration`.

Antes de `/verify`, el seller recomputa el hash sobre el reto presentado, compara todos los requirements (incluidos timeout y metadata) y comprueba vigencia y estado. Después exige verify válido y `settle.success=true`, transacción no vacía y red correcta antes de entregar datos. Los retos están en memoria: el almacenamiento persistente e idempotencia distribuida quedan fuera de este spike.

## Variables

Ver la raíz `.env.example`. `STELLAR_PRIVATE_KEY` y `RECIPIENT_SECRET_KEY` son secretos locales; nunca deben copiarse a ejemplos, fixtures, logs ni commits. `STELLAR_RECIPIENT` es únicamente la clave pública `G...` del recipient.

Las decisiones y evidencias testnet, incluida la limitación de smart accounts, están en [`docs/x402-spike-b.md`](../../docs/x402-spike-b.md).

## Pago desde la smart account de Leash

El modo Leash conserva el formato HTTP x402 v2 y anuncia el mecanismo de
settlement en `accepts[0].extra.leashSettlement` (`soroban-receipt-v1`). Este
mecanismo requiere `buyer:leash`. El cliente `exact` estándar usa el facilitador
y sigue disponible cuando se omite `LEASH_ACCOUNT_CONTRACT_ID` al arrancar el seller.

Para arrancar el seller desde este directorio con Node 24, configura:

- `LEASH_ACCOUNT_CONTRACT_ID` con la cuenta Leash desplegada en Stellar Testnet.
- `LEASH_DELIVERY_KEY` con 32 bytes aleatorios en hexadecimal. Genera el valor
  con `openssl rand -hex 32`, guárdalo en la configuración privada del seller y
  consérvalo entre reinicios. El buyer no necesita esta clave.
- `STELLAR_RPC_URL` con un RPC HTTPS de Testnet, `STELLAR_RECIPIENT` con el
  proveedor autorizado y `SELLER_RESOURCE_URL` con la URL exacta del recurso.
- `X402_AMOUNT_ATOMIC` con el precio en unidades de 10⁻⁷ USDC. Ajusta
  `X402_MAX_TIMEOUT_SECONDS` al tiempo de prueba y confirmación observado.

Ejecuta `npm start`. En el proceso del buyer, configura la misma cuenta, URL y
precio máximo, `STELLAR_PRIVATE_KEY` con la clave del agente registrado,
`LEASH_PROVER_BIN` con la ruta absoluta al ejecutable `leash-agent`, y
`LEASH_RECEIPT_FILE` con la ruta de un archivo nuevo en un directorio privado.
Opcionalmente, `LEASH_PROVER_TIMEOUT_SECONDS` ajusta el límite de prueba
(el valor por defecto es 600 segundos).

```sh
npm run buyer:leash
npm run buyer:leash -- --resume /path/to/private/receipt.json
```

El buyer lee política, gasto y cotización de un mismo ledger, genera la prueba
Groth16, simula la invocación y firma como agente. El seller consulta el hash
con el RPC configurado, comprueba el resultado confirmado de `execute_payment`,
los ocho campos del reto y el evento `payment_executed` emitido por la cuenta
configurada. Solo entonces devuelve el recurso y su información de settlement.
El JSON de éxito del buyer incluye `status`, `network`, `transaction`, `ledger`,
`challengeHash` y `data`.

El archivo de recuperación se escribe antes del envío, con permisos 0600, y
contiene el token privado de entrega y el sobre firmado. Usa `--resume` cuando se pierda la respuesta del RPC o del seller. El comando consulta el hash y, si sigue ausente y vigente, reenvía el mismo sobre sin construir otro pago. La oferta firmada permite reintentar la entrega durante una hora después
del vencimiento original, siempre que el pago se haya registrado antes de ese
vencimiento. Si no hay confirmación, comprueba el hash antes de iniciar otro
pago. La rotación de la clave del seller invalida las ofertas anteriores.

La respuesta contiene un conjunto de datos de demostración. Los tests usan
XDR de transacciones y eventos construidos localmente y un doble de RPC.
La prueba del flujo en Testnet requiere además una cuenta desplegada con USDC,
un agente registrado y un seal del guest compatible con el verificador
desplegado. La semántica de las comprobaciones sigue
[la referencia getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)
y [la guía de firmas Soroban](https://developers.stellar.org/docs/build/guides/transactions/signing-soroban-invocations).
