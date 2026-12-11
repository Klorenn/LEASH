# Leash — Arquitectura técnica

**Versión:** 0.1  
**Estado:** especificación inicial para validar mediante los spikes técnicos.

## 1. Objetivo

Leash permite que un agente solicite y complete pagos x402 con fondos de una smart account en Stellar únicamente cuando una prueba RISC Zero y las validaciones on-chain confirman que el pago exacto cumple la política vigente del owner.

## 2. Alcance cerrado del MVP

- Un owner.
- Una smart account.
- Un agente delegado.
- USDC de Stellar Testnet.
- Una política activa y versionada.
- Un proveedor x402 de demostración.
- Un contrato Reflector autorizado.
- Un guest RISC Zero.
- Un verificador Groth16 BN254 en Soroban.
- Una demo con pago válido, destinatario inválido, límite excedido, condición de precio fallida y replay.

No forman parte del MVP: múltiples activos, marketplace de políticas, multisig, recuperación social, MPP, mainnet ni analítica avanzada.

## 3. Invariantes de seguridad

1. El agente no posee una clave capaz de transferir fondos fuera de Leash.
2. El contrato nunca confía en una afirmación del agente o del backend.
3. Una prueba válida solo autoriza el pago contenido en su statement público.
4. Una prueba no puede reutilizarse con otro nonce, destinatario, importe, activo, reto x402 o política.
5. El presupuesto actual de la smart account es la fuente de verdad, no el valor aportado por el agente.
6. El owner puede pausar o revocar al agente sin mover los fondos.
7. La verificación, el consumo de nonce, el registro del reto, la actualización del presupuesto y la transferencia del token son atómicos. Si la entrega HTTP falla después de confirmar el pago, el buyer reintenta con el mismo recibo.
8. El contrato comprueba autorización, vigencia, frescura y límites aunque el prover ya los haya evaluado.

## 4. Política inicial

La política de demostración se define así:

> El agente puede gastar hasta 50 USDC por ventana diaria UTC, únicamente en el activo y hacia los destinatarios configurados, siempre que el precio actual de Reflector no haya caído más de un 10 % respecto al precio de referencia fijado por el owner en la versión activa de la política.

### Reglas deterministas

- `amount > 0`.
- `asset == policy.allowed_asset`.
- `recipient ∈ policy.allowed_recipients`.
- `spent_before + amount <= policy.daily_limit`.
- `oracle_snapshot.timestamp >= ledger_timestamp - max_oracle_age`.
- `oracle_snapshot.timestamp <= ledger_timestamp + allowed_clock_skew`.
- `oracle_snapshot.price > 0`.
- `oracle_snapshot.price * 10_000 >= policy.reference_price * 9_000`.
- `nonce` no utilizado.
- `deadline >= ledger_timestamp`.
- `agent` autorizado y no revocado.
- Smart account no pausada.

### Decisiones adoptadas

- La ventana diaria se calcula como `floor(ledger_timestamp / 86400)`; es UTC y determinista.
- El límite se expresa en unidades mínimas del activo. Para USDC con 7 decimales, 50 USDC equivalen a `500_000_000` unidades.
- El umbral se expresa en basis points: `1000 bps = 10 %`.
- La referencia de precio la fija el owner al crear una versión de la política.
- El MVP **no afirma medir una caída de 24 horas**. Mide la caída respecto a esa referencia owner-signed.
- Cambiar la referencia o cualquier regla crea una nueva versión de política.
- Toda la aritmética se realiza con enteros y operaciones comprobadas.

## 5. Componentes

### 5.1 Frontend

Responsabilidades:

- Conectar la wallet del owner.
- Mostrar configuración, balance, presupuesto y actividad.
- Firmar cambios administrativos.
- Iniciar escenarios de demo.
- Consultar estados del agente/prover.
- Mostrar transaction hashes y errores reales.

No contiene secret keys del agente ni decide por sí solo si un pago está autorizado.

### 5.2 API x402 de demostración

Responsabilidades:

- Responder `402 Payment Required` cuando no existe un pago válido.
- Emitir un reto con identificador único, activo, importe, destinatario y expiración.
- Comprobar el settlement antes de entregar el contenido.
- Impedir que un reto se utilice para otro recurso o condiciones distintas.

El modo estándar del Spike B usa el facilitador x402 de Testnet. El modo Leash
anuncia `soroban-receipt-v1`: la smart account ejecuta la transferencia SAC en
`execute_payment` y el buyer remite el hash confirmado con `PAYMENT-SIGNATURE`.
El seller verifica con Stellar RPC la invocación, el reto y el evento
`payment_executed` emitido por la cuenta configurada. Si coinciden, responde
con el recurso y `PAYMENT-RESPONSE`. El modo Leash requiere un cliente que
entienda esta extensión. La compatibilidad de cuentas Soroban con el
facilitador alojado sigue documentada en [Spike B](x402-spike-b.md).

### 5.3 Agente

Responsabilidades:

1. Solicitar el recurso.
2. Leer el reto x402.
3. Construir el `PaymentIntent`.
4. Obtener política, estado de gasto y snapshot autorizado.
5. Solicitar la prueba.
6. Construir y simular la transacción.
7. Autorizarla únicamente con sus permisos delegados.
8. Enviarla y esperar confirmación.
9. Completar el intercambio x402.
10. Publicar el resultado para el frontend.

El agente no puede elegir otra política, otro oráculo ni otro verificador distinto de los almacenados on-chain.

### 5.4 Prover RISC Zero

Responsabilidades:

- Validar la forma de la entrada.
- Ejecutar el guest de política.
- Generar el receipt.
- Producir el wrapping STARK → Groth16.
- Devolver seal, public inputs y journal.
- Identificar el `IMAGE_ID` utilizado.
- Informar del estado real del trabajo.

Una prueba cacheada debe mantener la misma vinculación completa al pago. No se puede asignar otro nonce o reto a una prueba existente.

### 5.5 Guest de política

Evalúa deterministamente la política y publica un journal canónico. Su salida no es una autorización autónoma: la smart account repite las comprobaciones que dependen del estado actual y valida la relación del statement con la operación.

### 5.6 Verificador Soroban

Responsabilidades:

- Normalizar los inputs criptográficos.
- Verificar Groth16 sobre BN254.
- Validar el programa permitido.
- Vincular claim y journal.
- Devolver éxito o fallar sin cambiar estado financiero.

El formato concreto de seal y public inputs queda sujeto al Spike A; no se presupone una codificación antes de probar el toolchain.

### 5.7 Leash Smart Account / Policy Engine

Responsabilidades:

- Custodiar fondos.
- Mantener owner, agente, política y dependencias autorizadas.
- Aplicar delegated auth.
- Consultar Reflector.
- Comprobar journal y pago.
- Consumir nonce y actualizar gasto.
- Ejecutar la transferencia o el pago.
- Ofrecer pausa, revocación y retirada owner-authorized.

## 6. Flujo principal

```mermaid
sequenceDiagram
    participant O as Owner
    participant A as Leash Account
    participant G as AI Agent
    participant X as x402 API
    participant P as RISC Zero Prover
    participant R as Reflector
    participant V as Verifier

    O->>A: Firma y publica Policy v1
    G->>X: GET recurso
    X-->>G: 402 + reto único
    G->>A: Lee política y estado actual
    G->>R: Obtiene snapshot autorizado
    G->>P: PaymentIntent + Policy + witnesses
    P-->>G: Groth16 proof + journal
    G->>A: execute_payment(intent, challenge, journal, seal)
    A->>A: Auth, pausa, nonce, deadline y política
    A->>R: Consulta y valida precio actual
    A->>V: verify(proof, public inputs)
    V-->>A: Prueba válida
    A->>A: Consume nonce y actualiza gasto
    A->>A: Transfiere USDC al proveedor y emite payment_executed
    G->>X: Reintenta recurso con el hash de la transacción
    X->>A: Contrasta la invocación y su evento con Stellar RPC
    X-->>G: Contenido pagado
```

## 7. Atomicidad y estados

`execute_payment` debe ser una única transición on-chain. Si falla cualquier validación o llamada necesaria, toda la invocación falla y no queda un débito de presupuesto aislado.

Estados del backend:

```text
requested → proving → proved → submitting → confirmed → fulfilled
                   ↘ failed             ↘ rejected/failed
```

Estos estados sirven para UX y observabilidad. No sustituyen al estado on-chain.

Los eventos de una transacción fallida no deben tratarse como un registro financiero persistente. El backend puede almacenar el motivo del rechazo obtenido por simulación o error de invocación.

## 8. Reintentos e idempotencia

- `request_id` y nonce identifican una única intención.
- Repetir una solicitud ya confirmada devuelve su resultado, no genera otro pago.
- El agente no reintenta ciegamente una transacción con resultado desconocido.
- Primero consulta el hash/estado y el consumo del nonce.
- Un nuevo pago exige un nuevo reto, nonce y prueba.

## 9. Fuentes de verdad

| Dato | Fuente de verdad |
|---|---|
| Owner y delegados | Smart account |
| Política activa | Smart account |
| Gasto actual | Smart account |
| Nonce consumido | Smart account |
| Precio y timestamp | Reflector autorizado |
| Validez criptográfica | Verificador Soroban |
| Condiciones del servicio | Reto x402 vinculado al pago |
| Estado de transacción | Stellar RPC |
| Visualización de actividad | Backend indexado + evidencias on-chain |

## 10. Spikes que pueden modificar esta especificación

- **Spike A:** formato del receipt Groth16, construcción del claim, public inputs y recursos del verificador.
- **Spike B:** compatibilidad del facilitador x402 con smart accounts/delegated auth y punto exacto de ejecución.
- **Spike C:** interfaz, decimals y timestamps del contrato Reflector elegido.

Cualquier cambio deberá actualizar este documento, `contracts.md`, `proof-journal.md` y el roadmap.
