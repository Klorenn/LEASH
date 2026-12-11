# Leash — Diseño de Smart Account

**Estado:** implementada en `contracts/leash-account` y probada en Soroban local. Quedan pendientes el seal Groth16 del guest de Leash, los datos reales de Reflector en Testnet y la conciliación con el seller x402.

## Implementación del MVP

- El constructor exige autorización del owner e inicializa la política v1. Fija el verificador, el contrato del activo, el oráculo y el `IMAGE_ID`. El contrato valida la red del ledger contra la passphrase de Stellar Testnet y la red del reto contra `stellar:testnet`.
- El agente registrado llama a `execute_payment`. Soroban autoriza su dirección mediante `require_auth_for_args(request_id, intent, journal_hash)`. Una cuenta `G…` usa la autorización nativa de Stellar. Una cuenta `C…` debe implementar su propia autenticación Soroban.
- El activo es la dirección `C…` del Stellar Asset Contract de USDC. Los importes están en unidades atómicas del activo. En USDC con siete decimales, 50 USDC son 500 000 000 unidades.
- Se reutiliza `leash-policy-core` para reconstruir los 410 bytes del journal mediante el intent, el reto, el ledger, la política activa, el gasto previo y la respuesta exacta de `lastprice`. El verificador recibe el digest y el `IMAGE_ID` fijado. Si cambia la cotización entre prueba y envío se debe volver a probar con el snapshot vigente. El owner fija la referencia de precio en la escala del feed. El máximo de antigüedad configurable es 86 400 s y el de tolerancia de reloj es 300 s. [Interfaz de Reflector](https://reflector.network/docs/interface)
- El identificador de solicitud es `SHA-256(UTF-8(challenge.identifier))`. El seller emite UUID únicos. Cambiar el nonce no permite cobrar dos veces el mismo identificador. Los nonces, solicitudes y claves revocadas usan storage persistente. Si el dato se archiva, debe recuperarse con el valor anterior. `renew` extiende la instancia y la política activa antes del archivado. [Restauración de storage persistente](https://developers.stellar.org/docs/tools/cli/cookbook/restore-contract-storage)
- `execute_payment` devuelve un `PaymentRecord` al completar el pago. Los errores revierten todos los cambios y eventos de la invocación. Los rechazos se consultan mediante el resultado de la invocación.
- El contrato transfiere el token directamente desde la cuenta al destinatario del reto. Queda pendiente que el seller compruebe que la transacción confirmada corresponde al reto que emitió y libere el recurso.

```bash
cargo test --locked -p leash-account -p risc0-verifier -p leash-policy-core
cargo build --locked --release --target wasm32v1-none -p leash-account
LEASH_ACCOUNT_TEST_WASM="$PWD/target/wasm32v1-none/release/leash_account.wasm" \
  cargo test --locked -p leash-account
```

Los tests nativos y Wasm de la smart account usan un Stellar Asset Contract local y dobles de oráculo y verificador. Incluyen firmas Stellar Ed25519 del agente, permisos de retiro y reversión del estado cuando falla la transferencia. Los tests del verificador validan un seal Groth16 upstream con su propio journal e `IMAGE_ID`.

---

Los apartados siguientes conservan la propuesta original. Para la interfaz y el modelo de autorización vigentes, consulta el código y las decisiones de implementación de arriba.

## 1. Responsabilidades

- **`contracts/leash-account`** (contrato Soroban): custodia USDC, guarda política y estado de gasto, verifica la prueba RISC Zero y ejecuta el pago atómicamente con el reto x402.
- **No hay tercer contrato de política**. Toda la lógica determinista vive en `circuits/policy-core` + guest RISC Zero. El contrato solo almacena estado y ejecuta `execute_payment`.

## 2. Configuración inicial (`__constructor`)

| Campo | Tipo | Descripción |
|------|------|-------------|
| `owner` | `Address` | Dirección del creador; único autorizado para modificar configuración. |
| `agent` | `Address` | Dirección del agente autorizado (puede ser `C...` contrato o `G...` cuenta). |
| `verifier` | `Address` | Dirección del verificador RISC Zero (`RiscZeroGroth16Verifier`). |
| `allowed_asset` | `Address` | Dirección del Stellar Asset Contract de USDC (`C…`). |
| `oracle` | `Address` | Dirección del contrato Reflector que provee precios. |
| `paused` | `bool` | Bandera owner-modificable; impide `execute_payment` inmediatamete. |
| `agent_revoked` | `bool` | Bandera owner-modificable; impide nuevos pagos del agente. |

---

## 3. Almacenamiento (`DataKey`)

| Key | Contenido |
|-----|-----------|
| `Config` | `Config` struct. |
| `Policy(u64)` | `Policy` struct; versionada por `version`. |
| `Spending(Address, u64)` | `(spent_before: i128, window_start: u64)` por agente y ventana UTC. |
| `Nonce(Address, u128)` | Nonce consumido por agente para evitar replay. |
| `Request(BytesN<32>)` | Hash del `request_id` para idempotencia. |

---

## 4. Estructuras de datos

### 4.1 `Config`

```rust
Config {
    owner: Address,
    agent: Address,
    verifier: Address,
    allowed_asset: Address, // USDC issuer
    oracle: Address,
    paused: bool,
    agent_revoked: bool,
}
```

### 4.2 `Policy`

```rust
Policy {
    version: u64,
    policy_hash: BytesN<32>,   // hash canónico de la política.
    daily_limit: i128,         // Límite diario (ej. 500_000_000 = 50 USDC).
    allowed_asset: Address,    // Debe ser allowed_asset de Config.
    allowed_recipients: Vec<Address>,
    oracle_asset: Address,     // Direccion Reflector (o precio feed).
    reference_price: i128,     // Referencia fijada por el owner.
    max_price_drop_bps: u32,   // Umbral máximo (ej. 1_000 = 10%).
    max_oracle_age: u64,       // Máxima antigüedad permitida (segundos).
    allowed_clock_skew: u64,   // Tolerancia de reloj del agente.
    active: bool,
}
```

### 4.3 `PaymentIntent`

Igual que en `docs/contracts.md` sección 4; contiene todos los campos del reto x402 y los datos del pago.

### 4.4 `PaymentResult`

```rust
enum PaymentResult {
    Executed,          // Pago completado satisfactoriamente.
    Rejected,          // Prueba o validación fallida; no se transferen fondos.
    Paused,            // Contrato pausado.
    AgentRevoked,      // Agente revocado.
    LimitExceeded,     // Gasto superaría daily_limit.
    InvalidJournal,    // Journal v1 inválido o no coincide.
    InvalidProof,      // Verificador rechazó la prueba.
    InvalidChallenge,  // Reto x402 mal formado o hash no coincide.
    Expired,           // Deadline pasado o nonce usado.
}
```

---

## 5. Flujo lógico: `execute_payment`

**Orden de comprobaciones (abort early):**

1. **Autorización de agente (`__check_auth`)**.
   - El agente firma un `auth_entry` que el contrato valida con `auth_context`.
   - La firma debe cubrir: `request_id`, `agent`, `policy_version`, `journal_hash` y los datos del `PaymentIntent`.
   - Si falla → `PaymentResult::AgentRevoked` o `Unauthorized`.

2. **Pausa y revocación**.
   - Si `paused` → `PaymentResult::Paused`.
   - Si `agent_revoked` → `PaymentResult::AgentRevoked`.

3. **Formato y rangos básicos**.
   - `intent.amount > 0`.
   - `intent.amount <= daily_limit - spent_before` (con `checked_sub`).
   - `intent.deadline >= ledger_timestamp`.
   - Si falla → `PaymentResult::InvalidAmount` o `LimitExceeded`.

4. **Validación del journal v1**.
   - `journal` se decodifica (410 bytes) y se comparan campos críticos con storage/intent:
     - `journal.smart_account == contract.address` (o la cuenta correspondiente).
     - `journal.policy_hash` coincide con `policy.policy_hash` almacenado.
     - `journal.policy_version == policy.version`.
     - `journal.x402_challenge_hash` se recomputa del `intent.x402_challenge_hash` y se compara.
     - `journal.amount == intent.amount`.
     - `journal.nonce == nonce_almacenado` (o `intent.nonce` tras verificar no usado).
     - `journal.deadline <= intent.deadline` y `journal.deadline >= ledger_timestamp`.
     - `journal.action_hash == action_hash(intent)` (recomputado).
     - `journal.spending_window` coincide con `ledger_timestamp / 86_400`.
     - `journal.oracle_price` y `journal.oracle_reference_price` y `journal.max_price_drop_bps` son coherentes con la política.
     - `journal.max_price_drop_bps <= policy.max_price_drop_bps`.
   - Si cualquier campo no coincide → `PaymentResult::InvalidJournal`.

5. **Validación del reto x402**.
   - Requerir que `intent` venga con todos los campos del payload x402: `network`, `scheme`, `asset`, `amount`, `payTo`, `resource`, `identifier`, `expiration`.
   - Recomputar `x402_challenge_hash` sobre el JSON canónico y comparar con `journal.x402_challenge_hash`.
   - Verificar que `scheme == "exact"` y que `asset`/`payTo` correspondan al `allowed_asset` y al `journal.recipient`.
   - Verificar que `now_seconds < expiration` (no expirado).
   - Si falla → `PaymentResult::InvalidChallenge`.

6. **Consultar Reflector y validar precio**.
   - Leer precio actual del contrato Reflector (`oracle`).
   - `oracle.price > 0`.
   - `reference_price > 0`.
   - Calcular `retained_bps = BASIS_POINTS - policy.max_price_drop_bps`.
   - `scaled_price = oracle.price * BASIS_POINTS` (checked_mul).
   - `minimum_price = reference_price * retained_bps` (checked_mul).
   - Si `scaled_price < minimum_price` → `PaymentResult::PriceDropExceeded`.
   - Verificar frescura: `oracle.timestamp >= ledger_timestamp - policy.max_oracle_age`.
   - Si `oracle.timestamp > ledger_timestamp + policy.allowed_clock_skew` → `PaymentResult::StaleOracle` o `FutureOracle`.

7. **Cargar estado de gasto**.
   - `Spending(agent, window)` → `(spent_before, window_start)`.
   - `spent_after = spent_before + intent.amount` (checked_add).
   - Si `spent_after > policy.daily_limit` → `PaymentResult::LimitExceeded`.

8. **Consumir nonce y actualizar presupuesto**.
   - Marcar `nonce` como usado en `Nonce(agent, nonce)`.
   - `new_spent = spent_after`.
   - `new_window = ledger_timestamp / 86_400` (nueva ventana si cambió la fecha).
   - `set_spending(agent, window_start, new_spent)`.

9. **Ejecutar pago atómicamente**.
   - Transferir `intent.amount` USDC de `allowed_asset` (contract) a `intent.recipient`.
   - En una misma transacción (o subinvocación): actualizar `Spending`, `Nonce`, `Request`.
   - Si la transferencia falla → revertir todo los cambios de estado y devolver `PaymentResult::Rejected`.

10. **Emitir evento y retornar**.
    - `PaymentExecuted(request_id, agent, recipient, asset, amount, window)`.
    - Retornar `PaymentResult::Executed`.

---

## 6. `__check_auth` — Autorización del agente

El agente debe firmar un `auth_entry` que Soroban pueda verificar. El diseño usa el mecanismo nativo de auth entries de Soroban:

**Payload de firma** (lo que cubre el `SignaturePayload`):

```
auth_context.fields = [
    request_id,       // BytesN<32> hash del PaymentIntent.
    agent,            // Address del agente.
    policy_version,   // u64 versión de la política.
    journal_hash,     // BytesN<32> SHA-256(journal_canonical_bytes).
    intent.scheme,    // "exact".
    intent.asset,     // Address del activo.
    intent.amount,    // i128 importe.
    intent.payTo,     // Address destinatario.
    intent.resource,  // Resource string del reto.
]
```

**Cómo funciona**:

1. El agente (fuera del contrato, en el runtime o firmware del agente) firma este payload con su clave secreta.
2. El contrato llama a `env.auth()` o usa el cliente Soroban para verificar la firma contra `auth_context`.
3. Si la firma es válida y coincide con `agent` almacenado en Config, la autorización pasa.
4. Si la firma usa otra clave o la `agent` no coincide → `PaymentResult::Unauthorized`.

**Objetivo de seguridad**: Impide que el agente eluda Leash usando otra wallet o clave. La firma atiende al `auth_context`, no a un string arbitrario; el contrato solo deja pasar si la firma cubre exactamente los campos acima y la `agent` es la configurada.

**Consideraciones**:

- Si el agente es una cuenta contrato `C...`, el contrato puede leer `auth_context` directamente.
- Si el agente es una cuenta `G...`, el flujo externo debe proveer el `auth_entry` al contrato.
- El contrato **no almacena la clave secreta** del agente; solo valida la firma.

---

## 7. Validaciones cruzadas con el journal v1

| Campo del journal | Validación en contrato |
|-------------------|------------------------|
| `schema_version == 1` | Requerido obligatoriamente. |
| `domain_separator` | Deriva `policy_hash`; se compara contra el almacenado. |
| `network_id` | Debe ser `SHA-256("stellar:testnet")` o la passphrase acordada. |
| `smart_account` | Debe coincidir con `contract.address` (o la cuenta designada). |
| `agent` | Debe coincidir con `Config.agent` o ser el agente autorizado. |
| `asset` | Debe ser `Config.allowed_asset`. |
| `recipient` | Debe estar en `policy.allowed_recipients` y ser la misma que `intent.payTo`. |
| `amount` | `amount > 0` y `amount` debe coincidir con `intent.amount`. |
| `x402_challenge_hash` | Recomputado y comparado contra `intent.x402_challenge_hash`. |
| `policy_hash` | Debe coincidir con `policy.policy_hash` actual. |
| `policy_version` | Debe ser `policy.version`. |
| `spending_window` | `ledger_timestamp / 86_400`. |
| `spent_before` | Debe ser el gasto on-chain previo; se suma `amount` y se compara con `daily_limit`. |
| `oracle_price` | Must be > 0; se contrasta con Reflector. |
| `oracle_reference_price` | Must equal `policy.reference_price`. |
| `oracle_timestamp` | Must be fresh: `now - max_oracle_age <= timestamp <= now + allowed_clock_skew`. |
| `max_price_drop_bps` | Must be <= `policy.max_price_drop_bps`. |
| `nonce` | Must not be used; stored and consumed. |
| `deadline` | Must be >= `ledger_timestamp` and <= `intent.expiration`. |
| `action_hash` | Must equal `action_hash(intent)` recomputado. |

Si alguna validación falla, el pago se rechaza y **todo el estado revertido**.

---

## 8. Diseño de amenazas (P0–P3)

| Amenaza | Mitigación |
|---------|------------|
| **Replay** (misma prueba reenviada) | Nonce consumido y almacenado; `Spending` por agente+ventana. |
| **Nonce reutilizado** | `Nonce(Address, u128)` chequeado antes de aceptar; `set_spending` actualiza. |
| **Cambio de importe después de probar** | El journal vincula `amount`; `intent.amount` se compara al journal y al gasto; `checked_add/sub` impide overflow. |
| **Política antigua** | `policy_version` y `policy_hash` verificados; cada `set_policy` incrementa versión y invalida pruebas viejas. |
| **Gasto sobre el límite** | `spent_before + amount > daily_limit` → `LimitExceeded`; `checked_add` aborta. |
| **Oracle stale/future** | `max_oracle_age` y `allowed_clock_skew` chequeados contra `ledger_timestamp`. |
| **Precio por debajo del umbral** | `scaled_price < minimum_price` → `PriceDropExceeded`; multiplicaciones checked. |
| **Destinatario no autorizado** | `recipient` debe estar en `allowed_recipients` y coincidir con `journal.recipient` y `intent.payTo`. |
| **Intento con journal de otro guest** | `policy_hash`, `x402_challenge_hash`, `action_hash` son específicos del guest y recomputados; fallarán si cambian parámetros. |
| **Agente cambia de wallet/clave** | `__check_auth` usa `auth_context` firmado; si la firma no cubre la `agent` configurada, falla. |
| **Subinvocación maliciosa** | El pago y las actualizaciones de estado están en la misma transacción; si falla la transferencia, todo se revierte. |
| **Journal manipulado** | Cada campo del journal se valida contra storage/hashes; cualquier cambio rompe `policy_hash`/`action_hash`/`x402_challenge_hash`. |
| **Falsificación de auth_context** | El contrato verifica la firma contra el payload exacto; forjar `auth_context` requiere la clave del agente. |

---

## 9. Plan de tests Soroban (dobles de frontera, no on-chain aún)

Mientras Groth16 del guest no esté disponible, los tests se centran en:

1. **Integración con verificador Groth16 real** (upstream): probar que `MalformedSeal`, `InvalidSelector`, `InvalidProof`, `MalformedPublicInputs` se rechazan correctamente; que alteraciones del `journal`/`seal`/`IMAGE_ID` son rechazadas.
2. **Tests unitarios de `execute_payment`** con doubles de frontera:
   - Pago válido → `Executed`, estado actualizado.
   - Journal inválido (wrong hash, wrong version) → `InvalidJournal`.
   - Reto x402 mal formado → `InvalidChallenge`.
   - Límite excedido → `LimitExceeded`.
   - Oracle stale → `StaleOracle`.
   - Precíodrop → `PriceDropExceeded`.
   - Agente no autorizado → `Unauthorized`.
   - Pausa → `Paused`.
   - Agente revocado → `AgentRevoked`.
   - Nonce usado → `Expired`.
   - Límite exacto al borde → `Executed` o `LimitExceeded` según caso.
3. **Tests de frontera** para `__check_auth`:
   - Firma válida → pasa.
   - Firma con clave distinta → falla.
   - Campo `agent` incorrecto en payload → falla.
4. **Tests de frontera de frontera** para `from_strkey` y StrKey (ya cubierto en `circuits/policy-core`); asegurar que `C...`, `G...` y `M...` se manejen según corresponda.

**Nota**: Hasta que el wrapping Groth16 del guest esté disponible, los proofs on-chain usarán fixtures o doubles de frontera. El diseño documenta esto como “pending on-chain proof verification until Groth16 wrapping is available”.

---

## 10. Decisiones abiertas / pendientes

| Pendiente | Razón | Próximo paso |
|-----------|-------|--------------|
| **Wrapping Groth16 del guest** | El entorno actual (macOS ARM64) no soporta Groth16; requiere x86. | Seguir plataforma x86 o prover remoto; documentar que `execute_payment` hasta entonces usa pruebas de frontera. |
| **Reflector real vs simulación** | El precio oracle se lee de un contrato Reflector en testnet; aún no hay despliegue. | Diseñar mock Reflector para tests; planear despliegue cuando sea viable. |
| **Settlement x402 real** | Requiere USDC en testnet vía faucet manual y ejecución del seller. | Documentado en `docs/x402-spike-b.md`; pendiente de financiar la faucet. |
| **Smart account `C...` vs cuenta `G...`** | El diseño soporta ambos; `__check_auth` y `auth_context` varían. | Definir cuál se usa en la configuración inicial; documentación en `Config.agent`. |
| **Node.js version en seller** | `package.json` declara `>=24`; evidencia anterior usó Node 22. | Fijar `.nvmrc` con `24` y registrar versión en evidencia. |

---

## 11. Referencias y fuentes

- `circuits/policy-core/src/lib.rs` — política, journal v1, hashes, StrKey.
- `docs/proof-journal.md` — layout 410 bytes, campos, validaciones.
- `docs/verification.md` — receipt STARK, IMAGE_ID, límites.
- `docs/x402-spike-b.md` — seller x402, facilitador, challenge hash.
- `docs/contracts.md` — estructura de contrato, PaymentIntent, eventos.
- `docs/technical-roadmap.md` — checklist por fases.
- Skill Stellar ZK proofs — modelo auth_context y custom accounts.
- `RISC0` docs 3.1.0 — receipt, journal, verifier interface.

---

## 12. Próximos hitos (después de este diseño)

1. **Generar wrapping Groth16** del guest (entorno x86 o proveedor compatible) y verificar `execute_payment` on-chain.
2. **Financiar USDC testnet** y ejecutar settlement x402 real.
3. **Validar Reflector en Testnet** y validar precio on-chain.
4. **Desplegar frontend** y flujo completo usuario → agente → pago → contenido.

--- 

Modificar `circuits/policy-core` o la codificación del journal requiere regenerar el guest, fijar su nuevo `IMAGE_ID` y verificar el seal correspondiente.
