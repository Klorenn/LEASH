# Leash · Checklist de cierre

La entrega técnica se cierra con un pago x402 de Leash confirmado en Stellar
Testnet y la entrega del recurso contra ese mismo hash. Para anunciar pagos
bajo demanda desde la web, también hace falta conectar y probar el disparador
público de la demo.

## Ya verificado

- [x] Publicar la [landing](https://klorenn.github.io/LEASH/) y el [dashboard](https://klorenn.github.io/LEASH/dashboard.html).
- [x] Desplegar el [dashboard y seller x402 en Render Free](https://leash-testnet.onrender.com/). La prueba pública comprobó una lectura real de Testnet y un reto HTTP 402.
- [x] Desplegar el verificador RISC Zero 3.1 y la smart account. Registrar las direcciones, los hashes de Wasm y las transacciones de despliegue.
- [x] Confirmar pausa y reanudación de la smart account en Testnet. Simular y registrar los rechazos por destinatario, presupuesto y vencimiento.
- [x] Fondear la smart account con 1 USDC de prueba.
- [x] Generar una prueba Groth16 del guest de Leash en GitHub Actions. El verificador aislado la aceptó en simulación de Testnet y rechazó la alteración del journal. La prueba usó un guest con un `IMAGE_ID` diferente del que espera la cuenta.
- [x] Identificar el binario exacto del guest esperado por la smart account y verificar localmente que el prover puede cargarlo.

Ver [evidencia de Testnet](testnet-evidence.md) para las transacciones y los
resultados de simulación.

## Prioridad 1 · Primer pago x402

- [x] **Medir el tiempo de referencia con el runner preparado.** GitHub Actions tardó 299 segundos en generar la prueba Groth16, excluyendo descarga de Docker y compilación. Quedaría 1 segundo de los 300 del reto para el resto del flujo. [Medición en GitHub Actions](https://github.com/Klorenn/LEASH/actions/runs/48786393248)
- [x] **Medir un prototipo de Noir.** La primera prueba local tardó 1,26 s y la segunda 0,20 s. El circuito cubre un subconjunto de la política. [Benchmark y alcance](noir-benchmark.md)
- [x] **Probar la vinculación del journal en el verificador aislado.** La prueba de Noir vincula los 410 bytes del journal. Testnet aceptó la prueba válida y rechazó el cambio de un byte del hash de la acción. La simulación presupuestó 90.290.749 instrucciones. [Resultado y reproducción](noir-benchmark.md)
- [x] **Validar Noir en la smart account de Testnet.** La cuenta reconstruye los inputs públicos desde sus datos autenticados y confirmó un pago de 0,001 USDC con el seller local. [Transacción confirmada](https://stellar.expert/explorer/testnet/tx/2f42d3ab955e225e46695af6c6168a62e510f77a347730c593dc9ec6a07f26ac)
- [x] **Reintentar la entrega local.** El buyer recuperó la respuesta para el mismo hash usando el recibo guardado.
- [x] **Conectar el prover Noir al buyer.** Node genera la prueba y el buyer conserva la firma. El contrato verifica el digest de la clave y reconstruye los inputs públicos.
- [x] **Ejecutar el pago contra Render.** La prueba se generó para el reto del seller público. El pago de 0,001 USDC de prueba se confirmó en el ledger 6195352. [Transacción confirmada](https://stellar.expert/explorer/testnet/tx/59a046065d4550d65b5bf81b7002038046a3bc072da13f1c5862cf11d8cb1e9f)
- [x] **Confirmar entrega y recuperación en Render.** El seller devolvió HTTP 200 con `PAYMENT-RESPONSE.success`. Recuperar el recurso conservó el hash y el saldo quedó en 0,008 USDC de prueba tras los dos pagos.

## Prioridad 2 · Demo pública y entrega

- [x] **Mostrar los pagos confirmados en la web.** El dashboard público lista los dos eventos. La landing enlaza a la cuenta Noir.
- [x] **Probar el replay contra el flujo financiado.** En Testnet, la simulación del primer pago con una secuencia nueva devolvió código 15 (`NonceUsed`).
- [ ] **Si la demo debe iniciar pagos desde la web**, conectar un disparador autorizado al buyer y al prover. Comprobar que se puede ejecutar con el Mac apagado y sin exponer la clave del agente. La URL pública actual muestra la actividad de Testnet en modo de solo lectura.
- [ ] **Repetir el flujo desde un checkout limpio** y dejar comandos, versiones, `IMAGE_ID`, direcciones y transacciones en un solo lugar.
- [ ] **Preparar la entrega de hackathon.** Revisar enlaces y CI, grabar el recorrido con evidencia y verificar la submission antes del cierre.
