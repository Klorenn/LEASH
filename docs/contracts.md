# Leash — Especificación de contratos

**Estado:** interfaces conceptuales; las firmas criptográficas finales dependen del Spike A.

## 1. Separación de responsabilidades

### `risc0-verifier`

Verifica la prueba y el statement criptográfico. No conoce presupuestos ni transfiere tokens.

### `leash-account`

Custodia fondos, almacena la política y el estado de gasto, consulta dependencias autorizadas y ejecuta el pago.

No se añadirá un tercer contrato de política salvo que la implementación demuestre una necesidad clara.

## 2. Configuración

```rust
Config {
    owner: Address,
    agent: Address,
    verifier: Address,
    allowed_asset: Address,
    oracle: Address,
    paused: bool,
    agent_revoked: bool,
}
```

La configuración mutable solo cambia mediante funciones owner-authorized específicas. No se ofrece una función genérica que permita sustituir todas las dependencias sin controles.

## 3. Política

```rust
Policy {
    version: u64,
    policy_hash: BytesN<32>,
    daily_limit: i128,
    allowed_asset: Address,
    allowed_recipients: Vec<Address>,
    oracle_asset: Address,
    reference_price: i128,
    max_price_drop_bps: u32,
    max_oracle_age: u64,
    allowed_clock_skew: u64,
    active: bool,
}
```

Restricciones:

- `daily_limit > 0`.
- `reference_price > 0`.
- `max_price_drop_bps <= 10_000`.
- `max_oracle_age` y `allowed_clock_skew` acotados.
- Número de destinatarios acotado para evitar loops controlados por el caller.
- `allowed_asset` coincide con la configuración financiera del MVP.

## 4. PaymentIntent

```rust
PaymentIntent {
    request_id: BytesN<32>,
    agent: Address,
    asset: Address,
    recipient: Address,
    amount: i128,
    x402_challenge_hash: BytesN<32>,
    policy_version: u64,
    spending_window: u64,
    spent_before: i128,
    oracle_snapshot: OracleSnapshot,
    nonce: u128,
    deadline: u64,
    action_hash: BytesN<32>,
}
```

El intent no es confiable por sí mismo. Cada campo se contrasta con storage, Reflector, el reto y el journal.

## 5. Storage conceptual

```rust
enum DataKey {
    Config,
    Policy,
    PolicyVersion(u64),
    Delegate(Address),
    Spending(Address, u64),
    Nonce(Address, u128),
    Request(BytesN<32>),
}
```

- `Config`: instance storage.
- Políticas y registros duraderos: persistent storage.
- Nonces: persistencia suficiente para impedir cualquier replay dentro de su vigencia y de las necesidades de idempotencia.
- Ningún permiso desaparece únicamente porque otro actor no extienda un TTL.
- Las entradas críticas reciben gestión explícita de TTL.

## 6. Funciones administrativas

### `__constructor`

Configura owner, agente, dependencias y política inicial. Se ejecuta una sola vez.

### `set_policy(policy)`

- Requiere owner.
- Incrementa la versión de forma monotónica.
- Guarda hash y configuración.
- Invalida pruebas de versiones anteriores para nuevas ejecuciones.
- Emite `PolicyUpdated`.

### `pause` / `unpause`

- Requieren owner.
- `pause` impide nuevas ejecuciones inmediatamente.
- No retira fondos ni modifica el historial.

### `revoke_agent`

- Requiere owner.
- Impide cualquier nuevo pago del agente.
- Las pruebas anteriores dejan de ser utilizables.

### `register_delegate` / `remove_delegate`

- Requieren owner.
- Solo direcciones registradas pueden ejercer permisos delegados.
- Permisos limitados a las funciones previstas.

### `withdraw(recipient, amount)`

- Requiere owner.
- Valida destinatario e importe.
- Es una capacidad del owner, no del agente.
- Emite `OwnerWithdrawal`.

## 7. Ejecución

Firma conceptual:

```rust
execute_payment(
    intent: PaymentIntent,
    journal: Bytes,
    seal: Bytes,
    public_inputs: ProofInputs,
) -> PaymentResult
```

Orden lógico:

1. Autorizar al agente/delegado en la capa externa.
2. Comprobar pausa y revocación.
3. Validar forma, importe y rangos.
4. Comprobar deadline y nonce.
5. Cargar política activa y contrastar versión/hash.
6. Comprobar activo y destinatario.
7. Comprobar ventana y `spent_before` con storage.
8. Validar el reto x402 y su hash.
9. Consultar Reflector y validar precio, referencia, timestamp y caída.
10. Validar journal canónico contra el intent.
11. Invocar el verificador autorizado.
12. Calcular `new_spent` con `checked_add`.
13. Consumir nonce y actualizar presupuesto.
14. Ejecutar pago o transferencia en la misma invocación.
15. Guardar correlación del request y emitir `PaymentExecuted`.

Si una llamada posterior falla, toda la transacción debe revertir. Los tests deben demostrar que no queda un nonce o débito parcial cuando el pago no se ejecuta.

## 8. Lecturas

```text
get_config()
get_policy()
get_policy_version(version)
get_spent(agent, window)
is_nonce_used(agent, nonce)
get_request(request_id)
is_paused()
is_agent_revoked()
```

Las lecturas no sustituyen autorizaciones ni se utilizan para permitir escrituras públicas.

## 9. Eventos

- `PolicyUpdated(version, policy_hash)`.
- `Paused(owner)`.
- `Unpaused(owner)`.
- `AgentRevoked(owner, agent)`.
- `DelegateRegistered(owner, delegate)`.
- `DelegateRemoved(owner, delegate)`.
- `ProofVerified(request_id, policy_version)`.
- `PaymentExecuted(request_id, agent, recipient, asset, amount, window)`.
- `NonceConsumed(agent, nonce)`.
- `OwnerWithdrawal(recipient, amount)`.

Un error que aborta la transacción no constituye un evento financiero persistente `PaymentRejected`. El backend registrará el error y su evidencia de simulación o invocación.

## 10. Errores

```text
AlreadyInitialized
Unauthorized
Paused
AgentRevoked
InvalidAmount
ArithmeticOverflow
InvalidPolicy
PolicyVersionMismatch
InvalidAsset
InvalidRecipient
InvalidChallenge
InvalidSpendingWindow
StaleSpendingState
LimitExceeded
StaleOracle
FutureOracle
InvalidOraclePrice
PriceConditionFailed
Expired
NonceUsed
InvalidJournal
InvalidProof
InvalidRequest
DuplicateRequest
```

## 11. Tests de aceptación del contrato

- [ ] Owner puede actualizar política y pausar.
- [ ] Un tercero no puede ejecutar funciones administrativas.
- [ ] Un delegado no registrado no puede autorizar.
- [ ] Un pago completamente válido actualiza balance y presupuesto.
- [ ] Una prueba válida para otro pago falla.
- [ ] Un nonce repetido falla.
- [ ] Una política antigua falla.
- [ ] Un `spent_before` obsoleto falla.
- [ ] Un precio obsoleto falla.
- [ ] Un importe negativo o cero falla.
- [ ] Una caída superior al umbral falla.
- [ ] Un token/recipient no permitido falla.
- [ ] Una falla del token no deja gasto ni nonce parcial.
- [ ] El owner puede retirar fondos tras revocar al agente.
