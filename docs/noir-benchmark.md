# Prueba de rendimiento de Noir

La prueba Groth16 de Leash tomó 299 segundos con el runner de GitHub Actions
preparado. El seller da 300 segundos para pagar, y la smart account reconstruye
el journal con la última cotización de Reflector. Aunque se amplíe el reto,
un cambio de cotización durante la generación puede invalidar la prueba.
[Ejecución de referencia](https://github.com/Klorenn/LEASH/actions/runs/48786393248)

El prototipo en `circuits/policy-noir` compila con Noir 1.0.0-beta.9 y
genera una prueba UltraHonk con Barretenberg 0.87.0 y transcript Keccak.
La medición inicial se hizo localmente en macOS ARM con Node 24.24.0 y un
hilo, antes de añadir la vinculación al journal.

| Operación | Medición |
| --- | ---: |
| Compilar el circuito | 267,3 ms |
| Generar el testigo | 21,6 ms |
| Generar la primera prueba | 1.256,2 ms |
| Generar la segunda prueba en el mismo proceso | 203,3 ms |
| Verificar localmente | 61,7 ms |
| Tamaño de la prueba devuelta por Barretenberg | 14.592 bytes |

Con los parámetros ya en caché, una segunda ejecución generó la primera
prueba en 442,6 ms y la siguiente en 194,5 ms.

El benchmark verifica una prueba válida, comprueba que alterar un dato público
invalida la prueba y rechaza cinco entradas por presupuesto, expiración, edad
de la cotización, caída del precio y destinatario. El circuito usa datos
públicos de ejemplo. Las cifras miden circuitos y máquinas distintos y no
incluyen la latencia del flujo x402 en producción.

Desde la raíz del repo, con Node 24:

```sh
npm --prefix circuits/policy-noir ci
LEASH_NOIR_CRS_DIR=/tmp/leash-noir-crs npm --prefix circuits/policy-noir run benchmark
```

La primera ejecución puede descargar parámetros públicos de Barretenberg.
Antes de migrar, la smart account debe reconstruir todos los inputs públicos
desde su propio estado, el journal canónico y el reto x402. También debe
fijar la clave de verificación y conservar la autorización y protección
contra replay. Quedan pendientes la simulación de la llamada completa al
contrato y el primer pago x402 confirmado.
[Verificador UltraHonk para Soroban](https://github.com/NethermindEth/rs-soroban-ultrahonk)

## Circuito con journal en Stellar Testnet

El circuito actualizado vincula los 410 bytes del journal a 14 campos BN254.
Cada campo se serializa en 32 bytes big-endian con un cero inicial y hasta
31 bytes del journal. El último lleva siete bytes y 24 ceros a la derecha.
Estos campos van después de los otros 75 inputs públicos. El fixture usa
datos sintéticos y respeta los offsets que el circuito comprueba.

La primera prueba tardó 1.008,9 ms y la segunda 320,6 ms. La prueba pesó
14.592 bytes. En Testnet se comprobó la clave almacenada y se simuló la prueba
válida y el rechazo al cambiar un byte del hash de la acción.

| Medición del circuito con journal | Resultado |
| --- | ---: |
| Ledger de simulación | 6194960 |
| Inputs públicos serializados | 2.848 bytes |
| Transacción de verificación sin firma | 17.732 bytes |
| Instrucciones presupuestadas | 90.290.749 |
| Comisión mínima de recursos estimada | 74.466 stroops |

Testnet admitía 400.000.000 instrucciones y 132.096 bytes por transacción.
Queda por medir la memoria y el presupuesto de `execute_payment` con
autorización, estado, Reflector y transferencia.
[Despliegue del verificador de prueba](https://stellar.expert/explorer/testnet/tx/720fc10daed2309a69697de6f9289ea71dcff836a9e596421fa6c95f69b52b1d)

Para repetir con las dependencias de `circuits/policy-noir` y `apps/web`:

```sh
LEASH_NOIR_CRS_DIR=/tmp/leash-noir-crs LEASH_NOIR_ARTIFACT_DIR=/tmp/leash-noir-journal npm --prefix circuits/policy-noir run benchmark
node scripts/check-noir-testnet.mjs CD3OGSYZC5FOKG243DK5UKU7UQ3ZKNTCNDRVIWLHDW5XB54VSL76OQ6B GAMVRP655JP2ZWNORBLL5JOPNHJHVPKLWRGCIZTROPND76VQSBCKMRM4 /tmp/leash-noir-journal
```

El Wasm se compiló con Stellar CLI 30.0.1 desde el commit
`84a8ced89bb9019a768166ad9d1e5fa4722bef5e` del verificador. El hash del Wasm
es `4392890bff734e5c3ddcf27841db47794b2ad7452f8398552bae0a2433351b23`.
