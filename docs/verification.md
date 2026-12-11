# Verificación de los incrementos implementados

## Evidencia vigente

El verificador desplegado usa los parámetros corregidos de RISC Zero 3.1
(selector `e71e6620`). La fixture oficial pasó contra el contrato Wasm y se
verificó en Stellar Testnet. El guest de Leash generó un STARK real local con
IMAGE_ID `af0b929ffb8d09c96c35e359c21361b6bb52c1fc0e332996220a8b2d015c9270`.
La cuenta desplegada, hashes de Wasm, verificación, lecturas y operaciones del
owner están en la [evidencia de Testnet](testnet-evidence.md).

La suite Rust del workspace, Clippy, formato, los tests Wasm del verificador y
la smart account, los checks del seller y los tests del cliente web se
ejecutaron localmente. El test Rust que requiere una prueba Groth16 del guest
se omite hasta que el runner genere la evidencia real.

## Historial del spike original

Las secciones siguientes conservan la evidencia del spike inicial con
RISC Zero 3.0 en el verificador de referencia y 3.1 en el host.

## Incremento guest/host: alcance ejecutado

- Guest real en `circuits/policy-guest`, compilado para
  `riscv32im-risc0-zkvm-elf` y embebido por `services/agent`.
- Lógica compartida en `circuits/policy-core`: Proof Journal v1 completo,
  dominio y red, direcciones, allowlist de destinatarios, activo, enlace al reto
  x402, hash/versión de política, ventana UTC, gasto/límite, precio/referencia,
  frescura del oráculo, nonce, deadline y `action_hash`.
- Journal v1 canónico de **410 bytes**, publicado solo al aceptar. Su layout está
  en `docs/proof-journal.md`, sección 9.
- Host ejecutable mediante `r0vm` local por IPC. Verifica el receipt contra el
  `IMAGE_ID` del ELF y decodifica el journal v1. No usa un servicio remoto.
- Tests nativos de política y test de ejecución/rechazo dentro del guest en
  dev-mode. Este último está etiquetado como ejecución sin prueba criptográfica.
- Se ejecutó también el host sin dev-mode y se generó y verificó localmente un
  receipt STARK/composite real del guest con journal v1. **No se generó ni
  verificó Groth16.**

## Toolchain observado

- Host/workspace: Rust/Cargo `1.100.1`.
- Guest: RISC Zero Rust `1.97.0`, instalado en el perfil de usuario con `rzup`.
- `risc0-zkvm = 3.1.0`, `cargo-risczero/r0vm = 3.1.0` y
  `risc0-build = 3.0.7`, fijados en manifests y lockfiles.
- `soroban-sdk 25.3.2` sigue resuelto desde el requisito `25.1.0`.
- Verificador upstream sin cambios: parámetros RISC Zero `3.0.0`, selector
  `73c457ba`, commit Nethermind
  `e8ff6ea202db195352c0141ecc533ff649393fe4`.

Raven llevó a las fuentes primarias de RISC Zero y al skill Stellar ZK. Las
fuentes consultadas fueron:

- <https://dev.risczero.com/api/zkvm/install>
- <https://dev.risczero.com/api/generating-proofs/local-proving>
- <https://dev.risczero.com/api/3.0/generating-proofs/local-proving>
- <https://dev.risczero.com/api/zkvm/quickstart>
- Crates.io y el código fuente `risc0/risc0` de las versiones indicadas.

Se eligió `risc0-zkvm 3.1.0` porque es la versión estable activa publicada; las
versiones 3.0.x consultadas están retiradas (`yanked`). Esto no demuestra que un
futuro seal 3.1.0 sea compatible con los parámetros 3.0.0 del verificador actual.
Esa compatibilidad solo podrá marcarse tras generar y verificar el wrapping real.

## Comandos y resultados del guest/host

Instalación ejecutada en el perfil de usuario, sin Docker ni secretos:

```bash
export PATH="$HOME/.cargo/bin:$HOME/.risc0/bin:$PATH"
curl -fsSL https://risczero.com/install | bash
rzup install rust 1.97.0
rzup install cargo-risczero 3.1.0
rzup install r0vm 3.1.0
rzup show
```

Ejecución dev-mode superada (no es evidencia criptográfica):

```bash
RISC0_DEV_MODE=1 RISC0_PROVER=ipc RISC0_BUILD_LOCKED=1 \
  cargo run --locked -p leash-agent
```

Salida relevante:

```text
mode=development (execution only; NOT a cryptographic proof)
journal_len=410
decoded=ProofJournal { schema_version: 1, amount: 25, spent_before: 50,
  oracle_price: 900, oracle_reference_price: 1000, policy_version: 7,
  nonce: 9, deadline: 1800000300, ... }
```

Proving local real ejecutado y receipt verificado por el host:

```bash
RISC0_DEV_MODE=0 RISC0_PROVER=ipc RISC0_BUILD_LOCKED=1 \
  cargo run --locked -p leash-agent
```

Salida relevante:

```text
mode=local-proving (STARK receipt; not Groth16; not on-chain authorization)
IMAGE_ID_WORDS=[9f920baf, c9098dfb, 59e3356c, b66113c2,
  fcc152bb, 9629330e, 2d8b0a22, 70925c01]
journal_len=410
decoded=ProofJournal { schema_version: 1, amount: 25, spent_before: 50,
  oracle_price: 900, oracle_reference_price: 1000, policy_version: 7,
  nonce: 9, deadline: 1800000300, ... }
```

Este `IMAGE_ID` corresponde al ELF actual, con la canonicalización estricta de
StrKey. El valor anterior (calculado antes de este cambio) queda obsoleto:
cualquier modificación en `circuits/policy-core/src/lib.rs` —aunque no sea de
test— cambia el ELF del guest y por tanto el `IMAGE_ID`. El layout del journal
sigue siendo de **410 bytes**. El receipt regenerado es STARK/composite real (no
Groth16). No se publica un seal Groth16 ni un fixture de este receipt en este
incremento.

## Bloqueo exacto para STARK → Groth16 en este entorno

El entorno es macOS ARM64 (Apple Silicon), sin Docker. La documentación primaria
de RISC Zero 3.0 y 3.1 indica que su prover Groth16 funciona actualmente solo en
x86 y que Apple Silicon no está soportado **incluso mediante Docker**. Por tanto,
el receipt STARK local sí es posible —y se ejecutó—, pero el wrapping Groth16
local no está disponible en esta máquina. No se usó un prover remoto ni se
instaló Docker. Hace falta un entorno x86 compatible con el flujo Groth16 de RISC
Zero; después deben comprobarse selector/parámetros y verificación en Soroban.

## Checks de workspace ejecutados

```bash
cargo fmt --all --check
cargo fmt --manifest-path circuits/policy-guest/Cargo.toml --check
RISC0_BUILD_LOCKED=1 cargo test --locked --workspace
RISC0_SKIP_BUILD=1 cargo clippy --locked --workspace --all-targets -- -D warnings
cargo build --locked --release --target wasm32v1-none -p risc0-verifier
scripts/verify-verifier-artifact.sh
```

`RISC0_SKIP_BUILD=1` se usa solo en Clippy para que el wrapper de Clippy no se
propague al cargo anidado del guest; el build real del ELF sí se ejecuta en los
tests y en ambos comandos del host. No se usa esta variable para generar evidence
de proving.

Resultado de tests: 14 tests de `leash-policy-core`, 1 test de ejecución del guest,
16 tests del verificador y 3 tests de `build-utils` superados; doctests sin
fallos. El test del guest comprueba un journal v1 válido y el rechazo de un
cambio de importe dentro del zkVM en dev-mode. Los tests de política cubren
journal v1 (longitud, versión, roundtrip, mutación de los 19 campos), vectores
StrKey de cuenta/contrato, muxed de 69 chars y muxed de 56 chars rechazados por
version byte, canonicalización de StrKey (longitud distinta de 56 y minúsculas
rechazadas, G/C canónicos aceptados), `address_type` comprometido en el digest y
validado, dominio/red/cuenta/agente/activo/allowlist, reto x402 y sus campos
(incluido `challenge.amount` no canónico → `InvalidChallengeAmount`), hashes de
política y acción, ventana UTC, gasto exacto/excedido/overflow, precios
inválidos, frescura y reloj, nonce, deadline, umbral de caída y vector compartido
Rust/TypeScript.

CI se actualizó para instalar el toolchain fijado, comprobar también el formato
del workspace independiente del guest y construirlo durante Clippy/tests. CI
remoto no se ha ejecutado porque el repositorio todavía no tiene remoto.

## Artefacto WASM reproducido

Para una comprobación limpia:

```bash
cargo clean
cargo build --locked --release --target wasm32v1-none -p risc0-verifier
scripts/verify-verifier-artifact.sh
shasum -a 256 target/wasm32v1-none/release/risc0_verifier.wasm
wc -c < target/wasm32v1-none/release/risc0_verifier.wasm
cmp target/wasm32v1-none/release/risc0_verifier.wasm \
  contracts/risc0-verifier/artifacts/risc0_verifier.wasm
```

Valores esperados y registrados:

```text
Tamaño: 27078 bytes
SHA-256: 88a368097c548854835b1ddbcc03f3fb8a3b6ec10466d2ed3c91df8d589f541f
```

`scripts/verify-verifier-artifact.sh` comprueba tamaño, hash completo e igualdad
byte a byte con `contracts/risc0-verifier/artifacts/risc0_verifier.wasm`. No se
modificó el código de producción ni el WASM publicado del verificador.

## Evidencia conservada del primer incremento

Los tests nativos mediante `soroban-sdk` y su host real usan una fixture Groth16
upstream válida y rechazan alteraciones de journal, `IMAGE_ID` y seal. Comprueban
`MalformedSeal` para longitudes 0, 259 y 261 bytes, `InvalidSelector` para el
selector alterado e `InvalidProof` para identidades G1 y G2. Coordenadas Fp
iguales al módulo, puntos G1/G2 fuera de curva y la alteración genérica del seal
son rechazadas por el host Soroban antes de llegar al resultado `VerifierError`;
los tests distinguen `Err(Err(_))` de `Err(Ok(VerifierError))`.

## Límites de esta evidencia

El wrapping Groth16 del guest, el pago x402 y la entrega vinculada a ese mismo
pago siguen pendientes. La transacción de verificación de Testnet corresponde
a la fixture upstream. Las simulaciones del verificador aislado no miden las
comisiones, el footprint ni los recursos de un pago completo de la smart account.
