# Leash

> **Give agents freedom. Keep them on a Leash.**

**Leash** es una capa de control verificable para agentes de IA que realizan pagos en Stellar. Permite que un agente compre servicios de forma autónoma, pero únicamente cuando puede demostrar con una prueba de RISC Zero que la operación cumple las reglas establecidas por su dueño.

**Sin prueba válida, no hay pago.**

---

## Estado del proyecto

Este documento describe la especificación inicial del producto, su arquitectura, las pantallas, las rutas y el plan de implementación para **Stellar Hacks: Full Orbit**.

- **Estado actual:** smart account y verificador probados en Soroban nativo y Wasm, seller y buyer x402 con comprobación de recibos Soroban, dashboard con modo Stellar Testnet y feed Reflector XLM/USD verificado. La cuenta y el verificador están desplegados en Stellar Testnet. [Evidencia de despliegue](docs/testnet-evidence.md).
- **Inicio de entregas:** 14 de diciembre de 2026.
- **Fecha límite:** 29 de diciembre de 2026.
- **Red objetivo para la demo:** Stellar Testnet.
- **Hackathon:** [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
- **Roadmap operativo:** [Roadmap técnico con checklist](docs/technical-roadmap.md). [Checklist de cierre](docs/launch-checklist.md).
- **Revisión por agentes:** [Flujo Builder → Auditor con Raven → Corrección](docs/agent-workflow.md).

> El verificador usa los parámetros corregidos RISC Zero 3.1, selector `e71e6620`. La prueba Groth16 oficial de RISC Zero valida ese verificador. El guest de Leash generó y verificó localmente un receipt STARK con journal de 410 bytes. El pago x402 real requiere el wrapping Groth16 del guest, USDC en la smart account y confirmación de Stellar Testnet. El seller valida el recibo y el evento antes de entregar el recurso. Los datos de ejemplo del dashboard se identifican como simulación.

Ejecuta el [dashboard](apps/web/README.md), consulta las [instrucciones del seller y buyer](services/seller/README.md) o sigue el [runbook de la demo](docs/demo.md).

---

## 1. El problema

Las empresas quieren utilizar agentes de IA capaces de comprar datos, llamar a APIs y pagar servicios automáticamente. Sin embargo, entregar una wallet con fondos a un agente plantea riesgos evidentes:

- Puede gastar más de lo autorizado.
- Puede pagar a destinatarios incorrectos o maliciosos.
- Puede tomar decisiones usando información obsoleta.
- Puede reutilizar autorizaciones válidas en otro contexto.
- Puede ser manipulado mediante prompts, herramientas o respuestas externas.
- El dueño no dispone de una forma criptográfica de comprobar cada decisión antes de ejecutarla.

Las reglas escritas en un prompt no constituyen una barrera de seguridad. Una aplicación backend tampoco es suficiente si el agente puede acceder directamente a la clave privada.

## 2. La solución

Leash transfiere la autoridad financiera a una **smart account controlada por el dueño**. El agente puede proponer pagos, pero no puede extraer fondos directamente.

Para cada pago:

1. El agente recibe una solicitud de pago x402.
2. Construye un `PaymentIntent` con el activo, destinatario, importe y solicitud asociada.
3. RISC Zero ejecuta la política y genera una prueba de que el pago la cumple.
4. La prueba se envía a Stellar junto con los datos públicos de la operación.
5. El verificador comprueba la prueba.
6. La smart account valida el contexto actual: nonce, expiración, política vigente, presupuesto, oráculo y permisos.
7. El contrato ejecuta el pago o lo rechaza atómicamente.

Leash no confía en lo que el agente afirma. Comprueba lo que el agente puede demostrar.

---

## 3. Usuario y caso de uso

### Usuario inicial

Equipos y empresas que despliegan agentes para comprar servicios digitales y necesitan controles financieros verificables.

### Caso de uso de la demo

Una empresa tiene un agente que compra datos mediante APIs x402. El owner configura la siguiente política:

> Puedes gastar un máximo de 50 USDC al día, únicamente a proveedores aprobados y siempre que la condición de precio definida mediante Reflector siga siendo válida.

El agente puede operar sin aprobación manual para cada solicitud, pero la smart account bloquea cualquier pago que salga de ese perímetro.

### Propuesta de valor

- Autonomía sin entregar control ilimitado.
- Reglas verificables criptográficamente.
- Fondos custodiados por una smart account.
- Controles de emergencia para pausar o revocar al agente.
- Registro auditable de pagos aprobados y rechazados.
- Integración de pagos de agentes, ZK, delegated auth y oráculos en Stellar.

---

## 4. Diferenciación

Leash no debe limitarse a generar un certificado ZK desconectado del pago. Su objetivo es cerrar el recorrido completo:

> **Prueba + validación del estado actual + autorización delegada + ejecución atómica del pago x402.**

La prueba queda vinculada al pago exacto y la smart account comprueba información que no puede resolverse únicamente dentro del circuito, como el gasto acumulado actual o si el agente acaba de ser revocado.

### Reglas iniciales del MVP

- Límite máximo diario en USDC.
- Lista de proveedores autorizados.
- Activo permitido.
- Condición de variación de precio usando Reflector.
- Expiración de cada autorización.
- Protección contra reutilización de pruebas.
- Pausa y revocación por el owner.

La expresión «caída del 10 %» debe definirse con una referencia y una ventana concretas. El agente nunca podrá proporcionar libremente su propio precio de referencia.

---

## 5. Alcance de la hackathon

### Incluido

- Una smart account de Leash.
- Un agente con permisos delegados.
- Una política configurable.
- Un circuito RISC Zero para validar la política.
- Verificación on-chain de una prueba Groth16 wrapped sobre BN254.
- Un recorrido de pago x402 real o una integración cuyas limitaciones se documenten honestamente.
- Consulta de Reflector con validación de frescura.
- Dashboard web responsive.
- Pagos válidos y rechazados demostrables en Stellar Testnet.
- Contract IDs y transaction hashes públicos.
- Tests, CI y despliegue reproducible.

### Fuera del MVP

- Múltiples redes o activos no controlados.
- Marketplace de políticas.
- Panel empresarial con roles complejos.
- Analítica histórica avanzada.
- Recuperación social o multisig compleja.
- Mobile nativo.
- Afirmaciones de privacidad que el circuito y los datos públicos no garanticen.
- Despliegue para producción o afirmación de auditoría de seguridad.

---

## 6. Arquitectura

```mermaid
flowchart LR
    Owner[Owner] -->|Configura política y fondos| Account[Leash Smart Account]
    Agent[AI Agent] -->|Solicita servicio| API[Paid API / x402]
    API -->|Payment Required| Agent
    Agent -->|PaymentIntent + datos| Prover[RISC Zero Prover]
    Oracle[Reflector] -->|Precio y timestamp| Prover
    Prover -->|Prueba + journal| Verifier[RISC Zero Verifier]
    Verifier -->|Resultado criptográfico| Policy[Leash Policy Engine]
    Account --> Policy
    Policy -->|Valida nonce, política, presupuesto y permisos| Account
    Account -->|Ejecuta o rechaza atómicamente| Payment[x402 Payment]
```

### Componentes

#### Leash Smart Account

- Custodia los fondos.
- Registra owner, agente y delegados autorizados.
- Ejecuta únicamente pagos validados.
- Mantiene presupuesto y nonces.
- Permite pausar, revocar y actualizar la política.

#### RISC Zero Verifier

- Verifica el seal y el receipt claim.
- Comprueba que la prueba corresponde al `IMAGE_ID` autorizado.
- Queda aislado de la lógica financiera para reducir la superficie de ataque.

#### Policy Engine

- Comprueba la versión y el hash de la política.
- Valida activo, proveedor, importe y condiciones del oráculo.
- Impide que una prueba válida se utilice en otra operación.
- Actualiza el gasto en la misma invocación que ejecuta el pago.

#### Agente y prover

- Consume una API que solicita pagos x402.
- Construye el `PaymentIntent`.
- Reúne los datos necesarios para evaluar la política.
- Genera la prueba y envía la solicitud.
- No dispone de una wallet externa capaz de eludir Leash.

#### Frontend

- Permite configurar y supervisar al agente.
- Explica por qué cada pago fue aprobado o rechazado.
- Muestra evidencias reales de Stellar.
- Ofrece una demo reproducible para los jueces.

---

## 7. Modelo de datos conceptual

### `Policy`

```text
policy_id
version
policy_hash
owner
agent
allowed_asset
allowed_recipients
daily_limit
oracle_address
oracle_asset
max_price_drop
reference_price_rule
max_oracle_age
status
created_at
updated_at
```

### `PaymentIntent`

```text
request_id
network
smart_account
agent
asset
recipient
amount
x402_challenge_id
policy_hash
policy_version
spending_window
spent_before
oracle_price
oracle_timestamp
oracle_reference
nonce
expires_at
```

### `PaymentRecord`

```text
id
request_id
agent_id
recipient
amount
asset
status: pending | proving | verifying | approved | rejected | executed | failed
rejection_reason
proof_id
transaction_hash
ledger
created_at
updated_at
```

> Estas estructuras describen el diseño conceptual. Los tipos definitivos se implementarán en Rust y TypeScript con validación y nombres coherentes.

---

## 8. Vinculación de la prueba

El journal público deberá comprometer, como mínimo:

- Red y smart account.
- Agente autorizado.
- Activo, destinatario e importe.
- Identificador de la solicitud o reto x402.
- Hash y versión de la política.
- Ventana de gasto y estado evaluado.
- Precio, referencia y timestamp del oráculo.
- Nonce y expiración.
- Identificador único de la acción.

Una prueba criptográficamente válida no basta: el contrato también debe comprobar que **demuestra la afirmación correcta para el pago que está ejecutando**.

---

## 9. Pantallas y diseño de producto

### Dirección visual

Leash utilizará un dashboard web oscuro, minimalista y premium, inspirado en productos fintech y herramientas de infraestructura modernas.

- Fondo negro azulado.
- Resplandor ambiental azul/violeta muy suave.
- Paneles oscuros ligeramente translúcidos.
- Barra lateral estrecha.
- Bordes redondeados y separadores sutiles.
- Verde menta reservado para estados verificados.
- Ámbar para procesos pendientes y rojo para bloqueos.
- Tipografía Inter o Geist.
- JetBrains Mono para importes, hashes, direcciones y pruebas.
- Contraste y tamaño de texto suficientes para una presentación en vivo.

### Navegación lateral

```text
Overview
Agents
Policies
Payments
Live Demo
Settings
```

### 9.1 Overview — `/`

Panel principal con:

- Balance de la smart account.
- Gastado hoy frente al límite diario.
- Estado del agente: activo, pausado o revocado.
- Pagos aprobados y rechazados.
- Actividad reciente.
- Política resumida en lenguaje natural.
- Botón visible para pausar al agente.

### 9.2 Agents — `/agents`

Listado de agentes asociados al owner.

Para el MVP puede existir un único agente, pero la ruta deja preparada la navegación:

- Nombre y dirección.
- Estado.
- Balance o cuenta asociada.
- Gasto diario.
- Última actividad.
- Acceso al detalle.

### 9.3 Agent detail — `/agents/[agentId]`

Vista individual del agente:

- Visualización `AI Agent → Leash → Treasury`.
- Balance y presupuesto restante.
- Estado de delegated auth.
- Política activa.
- Últimas operaciones.
- Controles de pausa y revocación.

Pestañas:

```text
/agents/[agentId]?tab=overview
/agents/[agentId]?tab=policies
/agents/[agentId]?tab=payments
/agents/[agentId]?tab=proofs
```

### 9.4 Policies — `/policies`

Listado de políticas, versión activa y estado.

### 9.5 Policy Builder — `/policies/new`

Constructor de una nueva política mediante controles simples:

- Límite diario.
- Proveedores permitidos.
- Activo.
- Regla de Reflector.
- Vigencia.
- Resumen legible antes de confirmar.

Ejemplo:

> Puedes gastar hasta 50 USDC al día, únicamente a proveedores aprobados y mientras la variación de precio no supere el umbral autorizado.

La firma y actualización de la política deberán quedar autorizadas on-chain por el owner.

### 9.6 Policy detail — `/policies/[policyId]`

- Versión y hash.
- Reglas configuradas.
- Historial de cambios.
- Agente al que se aplica.
- Opción de crear una nueva versión.
- Vista técnica opcional del JSON.

### 9.7 Payments — `/payments`

Tabla de actividad con filtros:

- Estado.
- Proveedor.
- Fecha.
- Importe.
- Motivo de rechazo.
- Transaction hash.

### 9.8 Payment detail — `/payments/[paymentId]`

Detalle completo de una operación:

```text
Proveedor aprobado          ✓
Límite diario               ✓  20 / 50 USDC
Condición de precio         ✓
Prueba RISC Zero            ✓  Válida
Nonce y expiración          ✓
Verificación del contrato   ✓  Confirmada
```

También incluirá:

- `PaymentIntent`.
- Journal público.
- Identificador de prueba.
- Errores o motivo de bloqueo.
- Enlace a la transacción en el explorer.

### 9.9 Live Demo — `/demo`

Pantalla principal para la presentación ante los jueces.

Escenarios:

1. Pago válido.
2. Proveedor no autorizado.
3. Límite diario excedido.
4. Condición de precio no cumplida.
5. Reutilización de una prueba.

Visualización del recorrido:

```text
Agent Request → Policy Evaluation → ZK Proof → On-chain Verification → Payment / Blocked
```

Cualquier prueba precomputada deberá identificarse como tal. La interfaz no mostrará como «en vivo» un paso que no se esté ejecutando realmente.

### 9.10 Settings — `/settings`

- Red y RPC.
- Wallet conectada.
- Owner y delegados.
- Direcciones de contratos.
- Explorer.
- Información de la versión desplegada.
- Zona de controles administrativos claramente diferenciada.

---

## 10. Rutas del frontend

| Ruta | Pantalla | Acceso |
|---|---|---|
| `/` | Overview general | Owner conectado |
| `/agents` | Listado de agentes | Owner conectado |
| `/agents/[agentId]` | Detalle del agente | Owner conectado |
| `/policies` | Políticas | Owner conectado |
| `/policies/new` | Crear política | Owner conectado |
| `/policies/[policyId]` | Detalle y versiones | Owner conectado |
| `/payments` | Historial de pagos | Owner conectado |
| `/payments/[paymentId]` | Detalle y prueba | Owner conectado |
| `/demo` | Demo guiada | Público o modo demo |
| `/settings` | Configuración y contratos | Owner conectado |

Si la conexión de wallet todavía no está implementada, la aplicación deberá mostrar un modo de solo lectura explícito, no simular una sesión segura.

---

## 11. API interna prevista

Estas rutas pertenecen al backend del agente y de la aplicación, no sustituyen las autorizaciones on-chain.

| Método | Ruta | Función |
|---|---|---|
| `GET` | `/api/health` | Estado de la aplicación y dependencias |
| `GET` | `/api/agents` | Obtener agentes |
| `GET` | `/api/agents/[agentId]` | Obtener un agente |
| `GET` | `/api/policies/[policyId]` | Obtener política y versión |
| `GET` | `/api/payments` | Listar operaciones |
| `POST` | `/api/payment-requests` | Crear una solicitud del agente |
| `GET` | `/api/payments/[paymentId]` | Consultar estado y evidencias |
| `POST` | `/api/proofs` | Iniciar generación de una prueba |
| `GET` | `/api/proofs/[proofId]` | Consultar generación de la prueba |
| `POST` | `/api/payments/[paymentId]/submit` | Enviar pago y prueba a Stellar |
| `GET` | `/api/oracle/price` | Obtener la lectura utilizada y su timestamp |
| `GET` | `/api/demo/scenarios` | Obtener escenarios de demo |
| `POST` | `/api/demo/reset` | Restablecer datos locales, solo en desarrollo |

### API x402 de ejemplo

| Método | Ruta | Función |
|---|---|---|
| `GET` | `/api/market/market-data` | Devuelve `402 Payment Required` o el contenido pagado |

El identificador del reto, el importe, el activo y el destinatario de x402 deberán coincidir con el `PaymentIntent` probado.

---

## 12. Interfaz conceptual de contratos

Los nombres definitivos podrán ajustarse durante la implementación.

### Funciones administrativas

```text
initialize / __constructor
set_policy
pause
unpause
revoke_agent
register_delegate
remove_delegate
withdraw
```

Todas requieren autorización explícita del owner o del delegado correspondiente.

### Funciones de pago

```text
execute_payment(payment_intent, proof, journal)
get_payment_status(request_id)
get_spending_window(agent, window)
is_nonce_used(agent, nonce)
```

### Funciones de lectura

```text
get_owner
get_agent
get_policy
get_config
is_paused
```

### Eventos

```text
PolicyUpdated
AgentRevoked
Paused
Unpaused
ProofVerified
PaymentExecuted
PaymentRejected
NonceConsumed
OwnerWithdrawal
```

Los eventos no sustituyen a la verificación del estado y las transacciones on-chain.

---

## 13. Seguridad del contrato

### Autorización

- `require_auth()` en cada función privilegiada.
- Owner obtenido desde storage, no desde un parámetro arbitrario.
- Autorización comprobada en cada capa que ejerza autoridad sobre fondos.
- Delegated auth limitado a direcciones previamente registradas.
- `__check_auth`, si se utiliza, deberá validar el `signature_payload` y los `auth_contexts` correctos.

### Pruebas y replay

- Verificar el `IMAGE_ID`.
- Validar el journal y su relación con el pago.
- Nonce único por agente y acción.
- Marcar el nonce como consumido atómicamente.
- Deadline explícito.
- No utilizar el TTL como mecanismo de expiración de permisos.

### Fondos y política

- Importes estrictamente positivos.
- Aritmética con operaciones `checked_*`.
- Activos y destinatarios autorizados.
- Política y versión vigentes.
- Gasto diario calculado sobre el estado actual.
- Actualización de presupuesto y transferencia en una única transición atómica.
- Pausa y revocación efectivas antes de cualquier pago nuevo.

### Oráculo y contratos externos

- Oráculo incluido en una allowlist.
- Precio positivo y dentro de límites razonables.
- Timestamp y antigüedad máxima comprobados.
- Regla de referencia inequívoca.
- Contratos externos autorizados; no aceptar direcciones arbitrarias.
- Fallos externos sin actualizaciones parciales del estado.

### Storage y recursos

- Claves de storage tipadas.
- TTL monitorizado y extendido donde corresponda.
- Colecciones y loops acotados.
- Simulación de CPU, memoria y footprint.
- WASM compilado para `wasm32v1-none` y tamaño verificado.

---

## 14. Estrategia de tests

### Unitarios

- Pago válido.
- Prueba corrupta o manipulada.
- `IMAGE_ID` incorrecto.
- Journal con importe o destinatario distinto.
- Nonce reutilizado.
- Prueba expirada.
- Política antigua.
- Proveedor, activo u oráculo no autorizado.
- Límite diario excedido.
- Varias pruebas generadas sobre el mismo estado anterior.
- Cambio de período de gasto.
- Precio obsoleto, inválido o fuera de rango.
- Cuenta pausada y agente revocado.
- Importe cero, negativo y overflow.
- Funciones administrativas sin autorización.
- Inicialización repetida, si no se utiliza `__constructor`.

### Integración

- Flujo `prove → submit → verify → execute` en red local.
- Integración con el token real utilizado en testnet.
- Solicitud x402 completa.
- Fallo del facilitador o token sin estado financiero inconsistente.
- Simulación, assemble, firma, envío y confirmación desde TypeScript.

### Seguridad adicional

- Assertions específicas sobre el árbol de autorización.
- Fuzzing de entradas críticas.
- Medición de recursos con pruebas realistas.
- Tests de eventos y errores.
- Rehearsal completo en Stellar Testnet.

---

## 15. Stack previsto

### Frontend

- Next.js / React.
- TypeScript.
- Tailwind CSS.
- Stellar JavaScript SDK.
- Integración de wallet compatible con el ecosistema Stellar.

### Contratos

- Rust.
- Soroban SDK.
- OpenZeppelin Contracts cuando corresponda y tras revisar su integración.
- Stellar CLI.

### Pruebas

- RISC Zero zkVM.
- STARK receipt envuelto en Groth16 sobre BN254.
- Verificador Soroban mediante las primitivas disponibles en la red objetivo.

### Pagos y datos

- x402.
- USDC en Stellar Testnet.
- Reflector.
- Stellar RPC y Horizon cuando sea necesario.

---

## 16. Estructura prevista del repositorio

```text
leash/
├── apps/
│   └── web/                 # Dashboard y Live Demo
├── services/
│   └── agent/               # Agente, prover y cliente x402
├── contracts/
│   ├── leash-account/       # Smart account, políticas y presupuesto
│   └── risc0-verifier/      # Verificación Groth16 BN254
├── circuits/
│   └── policy-guest/        # Programa ejecutado dentro de RISC Zero
├── scripts/
│   ├── deploy.ts            # Despliegue reproducible
│   ├── setup-demo.ts        # Configuración de la demo
│   └── verify-deployment.ts # Contract IDs y configuración
├── docs/
│   ├── architecture.md
│   ├── threat-model.md
│   ├── contracts.md
│   └── demo.md
├── .github/
│   └── workflows/           # Tests, lint, build y release
├── .env.example
├── README.md
└── LICENSE
```

---

## 17. Cómo ejecutar

### Incremento disponible: verificador Rust

Requisitos: Rust 1.100.1 con `rustfmt`, Clippy y el target `wasm32v1-none`.
Para compilar el guest se instala además el toolchain RISC Zero Rust 1.97.0;
`risc0-zkvm` y `r0vm` están fijados a 3.1.0 y `risc0-build` a 3.0.7. El host usa
el `r0vm` local mediante IPC, no un prover remoto. Docker no es necesario para
la ejecución dev-mode ni para el build del guest.

```bash
export PATH="$HOME/.cargo/bin:$HOME/.risc0/bin:$PATH"
curl -fsSL https://risczero.com/install | bash
rzup install rust 1.97.0
rzup install cargo-risczero 3.1.0
rzup install r0vm 3.1.0

cargo fmt --all --check
cargo fmt --manifest-path circuits/policy-guest/Cargo.toml --check
RISC0_SKIP_BUILD=1 cargo clippy --locked --workspace --all-targets -- -D warnings
RISC0_BUILD_LOCKED=1 cargo test --locked --workspace
RISC0_DEV_MODE=1 RISC0_PROVER=ipc cargo run --locked -p leash-agent
cargo build --locked --release --target wasm32v1-none -p risc0-verifier
scripts/verify-verifier-artifact.sh
```

`RISC0_DEV_MODE=1` ejecuta el guest pero **no genera una prueba criptográfica**.
El journal y el alcance exacto se describen en `docs/proof-journal.md`, sección 9.
El comando de proving local sin dev-mode genera como máximo un receipt STARK;
ningún receipt de este incremento debe describirse como Groth16 sin completar y
verificar el wrapping.

El WASM se genera en `target/wasm32v1-none/release/risc0_verifier.wasm`; su
hash, tamaño y comparación con el artefacto publicado se documentan en
`docs/verification.md`.
La procedencia de código y la fixture se documentan en `THIRD_PARTY_NOTICES.md`
y `contracts/risc0-verifier/fixtures/README.md`.

`.env.example` contiene únicamente configuración pública vacía para incrementos
futuros; no hace falta copiarlo para estos tests. Ningún secret key, seed phrase
o token privado deberá incluirse en el repositorio.

### Incremento disponible: seller x402 Spike B

Requiere Node.js 24 o superior. El paquete independiente está en `services/seller` y fija `@x402/*` 2.34.0:

```bash
cd services/seller
npm ci
npm run check
npm run facilitator:supported
npm run setup:testnet
npm start
# Con USDC testnet obtenido manualmente en Circle, en otra terminal:
npm run buyer:testnet
```

El setup ejecuta Friendbot y trustlines. Circle exige Captcha manual: elegir Stellar testnet y usar el payer `G...` impreso por setup. La ejecución de este spike confirmó el 402 y verify inválido real, pero **no completó un pago** por balance USDC insuficiente. Consultar `services/seller/README.md` y `docs/x402-spike-b.md` para evidencias y limitaciones.

### Experiencia completa prevista (todavía no disponible)

Los comandos `pnpm install`, `pnpm setup:testnet`, `pnpm dev` y `pnpm demo`
describen el objetivo de experiencia final, **no comandos disponibles en este
incremento**. El guest/host limitado y su proving local sí están disponibles con
los comandos anteriores; el wrapping Groth16, testnet, la smart account, x402 y
el frontend permanecen pendientes.

---

## 18. Demo prevista

1. El owner conecta su wallet.
2. Configura una política de 50 USDC diarios y un proveedor aprobado.
3. La smart account recibe fondos de testnet.
4. El agente solicita un recurso y recibe `402 Payment Required`.
5. RISC Zero evalúa la operación y genera la prueba.
6. Stellar verifica la prueba y ejecuta el pago.
7. La interfaz muestra el resultado y la transacción real.
8. El agente intenta pagar 75 USDC a otro proveedor.
9. El contrato bloquea la operación.
10. Se intenta reutilizar una prueba anterior y el nonce impide el replay.

### Evidencias que deben quedar publicadas

- Contract IDs.
- WASM hashes.
- Transaction hashes.
- Dirección de la smart account.
- Versión de la política.
- Enlace a la aplicación desplegada.
- Instrucciones de reproducción.
- Lista explícita de cualquier componente simulado.

---

## 19. Roadmap

### 10–13 de diciembre — Preparación

- Cerrar alcance y arquitectura.
- Diseñar pantallas y recorridos.
- Definir `PaymentIntent`, `Policy` y journal.
- Redactar threat model.
- Preparar estructura y dependencias.
- Revisar integración x402 y compatibilidad del verificador.

### 14–16 de diciembre — Prueba de viabilidad

- Guest mínimo de RISC Zero.
- Receipt y wrapping Groth16.
- Verificador BN254 en Soroban.
- Prueba válida y manipulada.
- Medición de recursos.

**Hito:** una prueba real verificada por un contrato.

### 17–20 de diciembre — Vertical slice

- Smart account y política inicial.
- Límite diario, allowlist y nonces.
- Integración con Reflector.
- Recorrido x402.
- Deployment en testnet.

**Hito:** solicitud real → prueba → verificación → pago o rechazo.

### 21–23 de diciembre — Producto

- Overview y detalle del agente.
- Policy Builder.
- Payments y payment detail.
- Live Demo.
- Pausa y revocación.
- Evidencias on-chain visibles.

### 24–26 de diciembre — Hardening

- Tests negativos y de integración.
- Revisión de delegated auth.
- Tests de replay y gasto concurrente.
- CI, licencia y documentación.
- Scripts de despliegue y verificación.
- Preparación desde un clon limpio.

### 27–28 de diciembre — Entrega

- Ensayo en otro ordenador.
- Demo de 2–3 minutos.
- Aplicación desplegada.
- Release y build verificable.
- README final.
- Entrega anticipada en DoraHacks.

### 29 de diciembre — Margen

- Corrección de problemas de última hora.
- Verificación final de enlaces, hashes e instrucciones.

---

## 20. Objetivo de puntuación

La hackathon evalúa sobre 100 puntos. El objetivo de Leash es maximizar cada categoría, aunque ninguna planificación garantiza una puntuación o posición concreta.

| Categoría | Objetivo | Evidencia necesaria |
|---|---:|---|
| Working product | **30/30** | Recorrido completo en testnet y setup reproducible |
| Innovation | **25/25** | Prueba vinculada al pago, estado actual, delegated auth y ejecución atómica |
| Market fit | **25/25** | Caso empresarial claro y controles financieros útiles |
| Code quality | **20/20** | Arquitectura modular, tests, CI, documentación y build verificable |
| **Total objetivo** | **100/100** | Nada esencial simulado o sin evidencia |

### Definition of Done

- [ ] El proyecto compila y ejecuta desde un clon limpio.
- [ ] El README contiene un comando de demo verificado.
- [ ] Existe una prueba RISC Zero real.
- [ ] La prueba se verifica on-chain.
- [ ] El pago válido funciona en Stellar Testnet.
- [ ] Los pagos inválidos se rechazan on-chain.
- [ ] El replay queda bloqueado.
- [ ] Reflector interviene en una regla real.
- [ ] x402 está integrado o sus límites se explican con precisión.
- [ ] El agente no puede eludir la smart account.
- [ ] Owner, pausa y revocación funcionan.
- [ ] Los tests críticos pasan en CI.
- [ ] Contract IDs y hashes están publicados.
- [ ] No existen secretos en el repositorio.
- [ ] Todo componente incompleto está identificado.

---

## 21. Referencias técnicas

- [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
- [Stellar Developer Documentation](https://developers.stellar.org/docs)
- [Delegated Auth example](https://developers.stellar.org/docs/build/smart-contracts/example-contracts/delegate-auth)
- [Stellar oracle providers](https://developers.stellar.org/docs/data/oracles/oracle-providers)
- [RISC Zero documentation](https://dev.risczero.com/api)
- [Stellar Protocol CAP-0074](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0074.md)

### Revisión de prior art

Raven identificó proyectos anteriores relacionados con ZK y pagos de agentes, entre ellos PayGuard Agent, Zentra Protocol y NeuroChain ZK Guardrail Attestation. Leash deberá diferenciarse mediante la ejecución completa y verificable, no únicamente mediante el uso de las mismas palabras tecnológicas.

---

## 22. Principio rector

> **El agente propone. RISC Zero demuestra. La smart account decide. Stellar deja constancia.**
