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
- [ ] **Validar el prover contra la cuenta actual.** Generar una prueba con el binario exacto o una compilación que reproduzca su `IMAGE_ID` y comprobar la coincidencia con `config.image_id`. Si no se puede reproducir o distribuir adecuadamente ese binario, decidir si conviene migrar la cuenta y su saldo de prueba.
- [ ] **Conectar el runner al buyer.** El runner recibe la entrada de política y devuelve la prueba. La clave del agente y la firma permanecen en el entorno del buyer. Registrar el tiempo desde la solicitud x402 hasta la confirmación.
- [ ] **Ejecutar y confirmar un pago real.** Pedir un reto nuevo al seller público, generar el sello para ese reto, simular y firmar el pago, enviarlo y guardar el hash, ledger, monto y evento `payment_executed`.
- [ ] **Confirmar la entrega y la recuperación.** El seller debe devolver HTTP 200 y `PAYMENT-RESPONSE.success` contra ese mismo hash. Reintentar con el recibo guardado y comprobar que conserva el hash y que el saldo solo se debita una vez.

La validación en Soroban define si se puede continuar con Noir. En el primer
pago, registrar cuánto tiempo consumen la cola, la prueba, el traslado y la
confirmación.

## Prioridad 2 · Demo pública y entrega

- [ ] **Mostrar un pago confirmado en la web.** El dashboard debe listar el evento real y enlazar el hash a Stellar Expert. La landing debe reflejar el estado comprobado.
- [ ] **Probar un rechazo y un replay contra el flujo financiado.** Registrar el código, la evidencia de Testnet y el saldo antes y después. Si se usa simulación, mostrarla como tal.
- [ ] **Si la demo debe iniciar pagos desde la web**, conectar un disparador autorizado al buyer y al prover. Comprobar que se puede ejecutar con el Mac apagado y sin exponer la clave del agente. La URL pública actual muestra la actividad de Testnet en modo de solo lectura.
- [ ] **Repetir el flujo desde un checkout limpio** y dejar comandos, versiones, `IMAGE_ID`, direcciones y transacciones en un solo lugar.
- [ ] **Preparar la entrega de hackathon.** Revisar enlaces y CI, grabar el recorrido con evidencia y verificar la submission antes del cierre.
