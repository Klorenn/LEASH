# Leash — Threat Model

## 1. Activos protegidos

- USDC de la smart account.
- Autoridad del owner.
- Integridad y versión de la política.
- Presupuesto disponible.
- Permisos delegados del agente.
- Nonces y autorizaciones x402.
- Integridad del journal y del `IMAGE_ID`.
- Disponibilidad del recorrido de pago.

## 2. Adversarios

Se asume que un atacante puede:

- Controlar todos los argumentos públicos.
- Controlar al agente y sus respuestas.
- Manipular prompts, herramientas y contenido de APIs.
- Reordenar o repetir solicitudes fuera de las garantías del ledger.
- Observar journals, transacciones y pruebas anteriores.
- Desplegar contratos que imiten tokens, oráculos o verificadores.
- Enviar importes negativos, valores extremos y bytes malformados.
- Intentar consumir recursos o provocar fallos costosos.

No se asume que el backend, el agente o el facilitador sean autoridades financieras confiables.

## 3. Amenazas y mitigaciones

| Amenaza | Resultado buscado | Mitigación | Test necesario |
|---|---|---|---|
| Wallet externa del agente | Eludir Leash | El agente no recibe claves de la cuenta de fondos | Revisión de setup y permisos |
| Prueba válida para otro pago | Cambiar destinatario/importe | Journal vinculado al intent completo | Mutar cada campo |
| Replay | Repetir un pago autorizado | Nonce on-chain y request idempotente | Reutilizar proof/nonce |
| Estado de gasto obsoleto | Superar límite con varias pruebas | Comparar `spent_before` con storage actual | Dos pruebas sobre mismo estado |
| Política antigua | Usar reglas retiradas | Hash y versión activos | Probar versión anterior |
| Oracle arbitrario | Inventar precio | Dirección de Reflector autorizada | Sustituir contrato |
| Oracle obsoleto | Usar condición antigua | Timestamp y edad máxima | Avanzar ledger timestamp |
| Referencia arbitraria | Falsificar caída | Referencia owner-signed en política | Alterar referencia |
| Owner falso | Cambiar política o retirar | Owner desde storage + `require_auth` | Caller no autorizado |
| Middleware sin auth | Consumir autorización pre firmada | Autorización en cada capa que ejerza autoridad | Assert exacto del auth tree |
| Delegado inyectado | Autorizar como otro signer | Delegados registrados y validados | Signer no registrado |
| Token malicioso | Simular pago o alterar flujo | Token allowlisted | Sustituir token |
| Importe negativo/cero | Mover fondos o corromper estado | Validación de dominio | Zero/negative/extremes |
| Overflow | Saltarse presupuesto | `checked_*` y límites | Valores máximos |
| Reinitialization | Capturar owner | `__constructor` o guard | Segunda inicialización |
| Journal malformado | Confundir parser/claim | Codificación canónica y longitud fija | Bytes cortos/largos |
| `IMAGE_ID` incorrecto | Probar otro statement | Programa permitido | Proof de otro guest |
| Facilitador/reto cambiado | Pagar otra solicitud | Hash determinista de red, esquema, activo, importe, destinatario, recurso, identificador y expiración; igualdad completa de requirements (Spike B TypeScript) | Mutaciones de los ocho campos, reto incorrecto, hash y timeout ejecutados |
| Fallo parcial del pago | Debitar sin recibir servicio | Invocación atómica e idempotencia | Forzar fallo |
| TTL como expiración | Mantener permiso indebidamente | Deadline explícito | Extender TTL |
| Loops sin límite | DoS por recursos | Allowlists acotadas | Entradas máximas |
| Secretos en cliente/logs | Robar claves | Claves solo servidor/CLI, `.env.example` | Escaneo de secretos |

## 4. Lo que la prueba ZK no garantiza

- Que la decisión sea económicamente inteligente.
- Que la API entregue contenido útil.
- Que el prompt del agente sea correcto.
- Que el estado siga igual después de generar la prueba.
- Que los datos públicos sean privados.
- Que una política mal configurada sea segura.
- Que el contrato esté auditado.

Leash garantiza únicamente las propiedades explícitamente implementadas y probadas.

## 5. Privacidad

El MVP no debe prometer confidencialidad total:

- Los pagos Stellar son observables.
- El journal contiene campos públicos.
- La política puede ser privada como witness, pero su hash y versión son públicos.
- Los proveedores, importes y activos incluidos en el journal no son secretos.

Cualquier afirmación de privacidad adicional exige otro diseño y nuevas pruebas.

## 6. Controles operativos

- Pausa inmediata.
- Revocación del agente.
- Owner withdrawal.
- Despliegue reproducible.
- Logs sin secretos.
- Reintentos idempotentes.
- Contract IDs y hashes documentados.
- Testnet únicamente durante la hackathon.
- Ninguna afirmación de producción o auditoría.

## 7. Revisión obligatoria antes de entregar

- [ ] Cada entrada pública tiene validación y tests.
- [ ] Cada función privilegiada requiere la autoridad correcta.
- [ ] Cada amenaza de esta tabla tiene mitigación implementada o limitación documentada.
- [ ] Los pagos fallidos no alteran presupuesto ni consumen fondos.
- [ ] El agente no puede sustituir dependencias.
- [ ] El setup no entrega una ruta de pago fuera de Leash.
- [ ] CI ejecuta los tests críticos.
