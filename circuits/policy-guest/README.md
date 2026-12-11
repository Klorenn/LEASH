# Policy guest

Guest RISC Zero real (`risc0-zkvm 3.1.0`) que evalúa la política Leash y publica
el **Proof Journal v1** cuando acepta. La lógica compartida vive en
`circuits/policy-core` y el host en `services/agent`.

Journal publicado: **410 bytes** canónicos, sin padding (layout y campos en
`docs/proof-journal.md`, sección 9).

Reglas implementadas:

- Dominio `leash/policy-payment/v1` y `network_id` derivado del reto x402.
- `smart_account`, `agent`, activo y destinatario ligados a la política aportada.
- Destinatario dentro de la allowlist (1..=16 entradas válidas).
- `amount > 0` en `u128`, con suma de gasto comprobada.
- `spent_before + amount <= daily_limit`.
- `x402_challenge_hash` recomputado sobre el reto completo y comparado con el
  intent (dominio `leash:x402-challenge:v1\0` sobre JSON canónico).
- `challenge.scheme == "exact"` y `asset`/`payTo` del reto decodificados y
  comparados con las direcciones del intent.
- `challenge.amount` interpretado como entero decimal canónico (solo dígitos) y
  comparado exactamente con `intent.amount`; `"25.0"` no se trunca.
- `policy_hash` recomputado y `policy_version` comprobados.
- Ventana diaria UTC derivada de `ledger_timestamp`.
- Precio actual y referencia estrictamente positivos.
- `oracle_price * 10_000 >= reference_price * (10_000 - max_price_drop_bps)` con
  multiplicaciones comprobadas y `max_price_drop_bps <= 10_000`.
- Frescura máxima del oráculo y tolerancia de reloj.
- `nonce` esperado; `deadline` vigente y no posterior a `challenge.expiration`.
- `action_hash` recomputado sobre la acción completa.

Una entrada rechazada hace fallar la ejecución del guest y no produce journal de
aprobación.

Límites reales (fuera del guest):

- La política, el `spent_before`, el nonce esperado, el `ledger_timestamp` y el
  snapshot del oráculo son entradas del host; no son estado autenticado on-chain.
- No existe smart account que verifique el journal, consuma el nonce y actualice
  el gasto de forma atómica.
- No hay lectura real de Reflector, ni settlement x402, ni despliegue en testnet.
- El receipt actual es STARK/composite local; no hay wrapping Groth16 ni
  autorización de fondos on-chain.

El crate tiene su propio workspace y lockfile porque se compila para
`riscv32im-risc0-zkvm-elf` con el toolchain RISC Zero Rust 1.97.0, no con el
toolchain nativo Rust 1.100.1 del proyecto.
