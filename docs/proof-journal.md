# Leash — Proof Journal v1

## 1. Propósito

El journal vincula una ejecución del guest RISC Zero con una única solicitud de pago. Verificar una prueba sin validar estos campos no autoriza ninguna operación.

## 2. Statement

El guest demuestra, en esencia:

> Conozco una política y los witnesses cuyo hash y versión corresponden a los declarados, y su evaluación determinista autoriza el `PaymentIntent` identificado por este journal.

La smart account comprueba además que la política sigue activa, el estado no ha cambiado de forma incompatible y el pago solicitado coincide exactamente con el statement.

## 3. Campos lógicos

| Campo | Tipo lógico | Descripción |
|---|---|---|
| `schema_version` | `u16` | Versión del journal; inicialmente `1` |
| `domain_separator` | `[u8; 32]` | Dominio de Leash para evitar reinterpretación |
| `network_id` | `[u8; 32]` | Hash de la passphrase o identificador de red acordado |
| `smart_account` | `AddressBytes` | Cuenta que custodia los fondos |
| `agent` | `AddressBytes` | Agente autorizado |
| `asset` | `AddressBytes` | Contrato del activo |
| `recipient` | `AddressBytes` | Destinatario exacto |
| `amount` | `u128` | Unidades mínimas; debe ser positivo |
| `x402_challenge_hash` | `[u8; 32]` | Compromiso con el reto completo |
| `policy_hash` | `[u8; 32]` | Hash de la política evaluada |
| `policy_version` | `u64` | Versión evaluada |
| `spending_window` | `u64` | Ventana diaria UTC |
| `spent_before` | `u128` | Gasto evaluado por el guest |
| `oracle_price` | `i128` | Precio en la escala de Reflector |
| `oracle_reference_price` | `i128` | Referencia fijada por la política |
| `oracle_timestamp` | `u64` | Timestamp de la lectura |
| `max_price_drop_bps` | `u32` | Umbral; demo `1000` |
| `nonce` | `u128` | Nonce único de la acción |
| `deadline` | `u64` | Expiración del permiso |
| `action_hash` | `[u8; 32]` | Identificador único de la acción |

## 4. Representación de direcciones

`AddressBytes` contiene:

```text
address_type: u8
address_key: [u8; 32]
```

El tipo distingue cuentas Stellar y contratos. La conversión desde StrKey se realiza una sola vez mediante utilidades compartidas y se valida con vectores de prueba. No se utilizan strings UTF-8 de longitud variable dentro del journal canónico.

## 5. Codificación canónica implementada

- Campos concatenados en el orden de este documento.
- Enteros unsigned en little-endian.
- `i128` representado como two's complement little-endian.
- Sin padding, nombres de campos ni representaciones JSON.
- Arrays de bytes incluidos con longitud fija.
- Ningún campo opcional en v1.
- `domain_separator = SHA-256("leash/policy-payment/v1")`.
- El guest publica exactamente los bytes canónicos mediante el mecanismo de journal de RISC Zero.
- `journal_digest = SHA-256(canonical_journal_bytes)` cuando se requiera comparar el digest.

La construcción específica del receipt claim y los cinco public inputs de Groth16 se implementará siguiendo el resultado del Spike A. No se sustituirá por un hash inventado ni se omitirá la vinculación al `IMAGE_ID`.

## 6. Hashes variables

### `x402_challenge_hash`

Ya está fijado e implementado en el guest (`x402_challenge_hash` en
`circuits/policy-core`) y verificado con un vector compartido Rust/TypeScript en
`fixtures/x402-challenge-v1.json`. No queda pendiente del facilitador elegido.

```text
x402_challenge_hash =
  SHA-256( "leash:x402-challenge:v1" || 0x00 || canonical_json )
```

- Dominio: `leash:x402-challenge:v1` seguido del byte nulo `0x00`.
- `canonical_json`: objeto JSON con claves en orden lexicográfico y sin espacios,
  con exactamente estos campos:
  - `amount` (string)
  - `asset` (string)
  - `expiration` (entero sin signo)
  - `identifier` (string)
  - `network` (string)
  - `payTo` (string)
  - `resource` (string)
  - `scheme` (string)
- Los strings se escapan según JSON (`"` → `\"`, `\` → `\\`, controles como
  `\u00XX`).
- El guest recomputa este hash sobre el reto recibido y lo compara con
  `intent.x402_challenge_hash`; además exige `scheme == "exact"` y que `asset` y
  `payTo` decodifiquen a las direcciones del intent. El detalle del layout y las
  reglas está en la sección 9.

El contrato debe recibir suficientes datos para recomprobar que el reto
presentado produce ese hash.

### `action_hash`

Compromiso con los campos de la acción y el dominio Leash. Sirve para indexación y correlación; no sustituye al nonce ni al resto de campos.

## 7. Validaciones fuera del guest

La smart account debe comprobar:

- `schema_version == 1`.
- Dominio y red esperados.
- `smart_account == env.current_contract_address()` o la cuenta correspondiente.
- Agente registrado y vigente.
- Activo y destinatario autorizados.
- Importe del intent igual al journal.
- Reto x402 igual al comprometido.
- Hash y versión de la política activa.
- Ventana actual.
- `spent_before` igual al gasto on-chain actual.
- Precio y timestamp coherentes con Reflector.
- Referencia igual a la de la política activa.
- Nonce no consumido.
- Deadline vigente.

Si cualquiera difiere, se rechaza el pago aunque Groth16 sea válido.

## 8. Vectores de test implementados

- [x] Serialización de un journal válido con bytes esperados.
- [x] Desserialización y round-trip.
- [x] Cambio de una unidad en `amount` cambia el digest.
- [x] Cambio de destinatario cambia el digest.
- [x] Cambio de nonce cambia el digest.
- [x] Cambio de red cambia el digest.
- [x] Cambio de reto x402 cambia el digest.
- [x] Cambio de política cambia el digest.
- [x] Precio negativo es rechazado.
- [ ] La prueba válida con un journal distinto no autoriza el pago (requiere smart account).
- [ ] La prueba de otra versión del guest no se acepta (requiere integración on-chain).
- [x] Vector compartido Rust/TypeScript del `x402_challenge_hash` (`fixtures/x402-challenge-v1.json`).
- [x] StrKeys no canónicos rechazados: longitud distinta de 56 (`ACCOUNT + "A"`) y minúsculas.
- [x] Cuenta muxed de 56 caracteres (35 bytes decodificados, version `0x60`, CRC válido) y muxed de 69 chars rechazadas en v1.
- [x] `address_type` comprometido en el digest y validado al decodificar (tags `0`/`1` válidos, otros rechazados).
- [x] `challenge.amount` no canónico (`"25.0"`) no se trunca: `InvalidChallengeAmount`.

## 9. Proof Journal v1 implementado

El guest publica únicamente el journal v1 cuando todas las reglas del subconjunto
implementado se cumplen. Una entrada rechazada hace fallar la ejecución del guest
y no produce un journal de aprobación.

La codificación canónica tiene **410 bytes**, sin padding. El valor 418 que
aparecía en una revisión anterior de esta especificación era un error aritmético;
el recálculo campo por campo es:

| Orden | Campo | Codificación | Bytes |
| ---: | --- | --- | ---: |
| 1 | `schema_version` | `u16` LE, valor `1` | 2 |
| 2 | `domain_separator` | `[u8; 32]` | 32 |
| 3 | `network_id` | `[u8; 32]` | 32 |
| 4 | `smart_account` | type tag `u8` + key `[u8; 32]` | 33 |
| 5 | `agent` | type tag `u8` + key `[u8; 32]` | 33 |
| 6 | `asset` | type tag `u8` + key `[u8; 32]` | 33 |
| 7 | `recipient` | type tag `u8` + key `[u8; 32]` | 33 |
| 8 | `amount` | `u128` LE | 16 |
| 9 | `x402_challenge_hash` | `[u8; 32]` | 32 |
| 10 | `policy_hash` | `[u8; 32]` | 32 |
| 11 | `policy_version` | `u64` LE | 8 |
| 12 | `spending_window` | `u64` LE | 8 |
| 13 | `spent_before` | `u128` LE | 16 |
| 14 | `oracle_price` | `i128` two's complement LE | 16 |
| 15 | `oracle_reference_price` | `i128` two's complement LE | 16 |
| 16 | `oracle_timestamp` | `u64` LE | 8 |
| 17 | `max_price_drop_bps` | `u32` LE | 4 |
| 18 | `nonce` | `u128` LE | 16 |
| 19 | `deadline` | `u64` LE | 8 |
| 20 | `action_hash` | `[u8; 32]` | 32 |
| | **Total** | | **410** |

Direcciones: `address_type = 0` para cuenta `G...` y `1` para contrato `C...`.
Las cuentas muxed `M...` se rechazan en v1. El decodificador comprueba longitud,
versión, CRC16-XModem de cada StrKey y type tag.

### Reglas evaluadas por el guest

- Dominio y red esperados, derivando `network_id` del reto.
- `smart_account`, `agent`, activo y destinatario ligados a la política aportada.
- Destinatario dentro de la allowlist.
- `amount > 0` y gasto con aritmética comprobada.
- `x402_challenge_hash` recalculado sobre el reto completo y comparado.
- Esquema `exact`, activo y `payTo` del reto convertidos y comparados.
- `policy_hash` y `policy_version` recalculados y comparados.
- Ventana diaria UTC derivada del `ledger_timestamp` aportado.
- Precio y referencia positivos, frescura máxima y tolerancia de reloj.
- Caída máxima en bps sin división y con multiplicaciones comprobadas.
- `nonce` esperado, `deadline` vigente y no posterior a la expiración del reto.
- `action_hash` recalculado sobre la acción completa.

### Límites que siguen fuera del guest

- El host aporta la política, el gasto, el nonce esperado, el timestamp y el snapshot al guest. La smart account contrasta el journal con su storage, el ledger y la cotización devuelta por el oráculo.
- La smart account verifica el journal, consume el nonce y actualiza el gasto de forma atómica en pruebas nativas de Soroban.
- La lectura `lastprice` se probó con un doble. Falta probarla con el contrato de Reflector en Testnet.
- El receipt actual es STARK/composite local; no hay wrapping Groth16 ni
  autorización de fondos on-chain.
- Por tanto, el journal v1 vincula la prueba a un pago concreto, pero **no es por
  sí solo una autorización ejecutable**. Falta el seal Groth16 del guest para completar un pago verificable en Testnet.
