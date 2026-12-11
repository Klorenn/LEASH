# Leash — Flujo de agentes

## Objetivo

Separar construcción y aceptación para evitar que quien escribe el código también se autoapruebe. El proyecto utiliza un ciclo adversarial con evidencia técnica de Raven.

## Roles

### Orquestador

El agente principal coordina el trabajo, mantiene el alcance y entrega contexto completo a cada agente. No sustituye los tests ni la revisión.

### Leash Builder

Definido en `.opencode/agents/leash-builder.md`.

- Implementa funciones y corrige hallazgos.
- Reproduce los fallos antes de arreglarlos cuando sea posible.
- Añade tests de regresión.
- Documenta cambios y limitaciones.
- No puede aprobar su propio trabajo.

### Leash Auditor

Definido en `.opencode/agents/leash-auditor.md`.

- Es el revisor «malvado»: busca activamente cómo romper Leash.
- Usa **Raven en todas las revisiones** para validar criterios técnicos.
- Ejecuta pruebas y revisa evidencias.
- No edita la implementación.
- Devuelve hallazgos priorizados, reproducción y acceptance tests.
- Puntúa internamente según los cuatro criterios oficiales, sin presentar esa nota como garantía.

## Ciclo obligatorio

```text
1. BUILD
   Builder implementa un incremento pequeño.
        ↓
2. VERIFY
   Builder ejecuta tests y entrega comandos/resultados.
        ↓
3. ATTACK
   Auditor consulta Raven, revisa y ataca el incremento.
        ↓
4. REPORT
   Auditor emite REJECTED con hallazgos o ACCEPTED sin bloqueadores.
        ↓
5. FIX
   Builder corrige cada P0/P1 y prueba la solución.
        ↓
6. RE-AUDIT
   El mismo ciclo se repite sobre los hallazgos y regresiones.
```

## Severidades

- **P0:** pérdida de fondos, bypass de política, autorización rota o sistema principal inutilizable.
- **P1:** replay, límite evadible, prueba mal vinculada, integración esencial falsa o tests críticos fallando.
- **P2:** bug acotado, documentación incorrecta, reproducibilidad deficiente o caso límite no cubierto.
- **P3:** mejora opcional de claridad, UX o mantenimiento.

## Condiciones para aceptar un hito

- Ningún P0/P1 abierto.
- Tests esenciales ejecutados y en verde.
- Criterios de salida del roadmap verificados.
- Evidencias reales disponibles para las funciones declaradas.
- P2 restantes registrados explícitamente.
- Ningún componente simulado presentado como terminado.

## Plantilla de handoff al Builder

```text
Milestone: hito afectado
Audit verdict: REJECTED
Findings: informe completo del Auditor
Required work: IDs P0/P1
Constraints: no cambiar el alcance ni debilitar tests
Expected evidence: comandos, tests y archivos actualizados
```

## Plantilla de revisión

```text
Milestone: hito revisado
Changed files: archivos afectados
Claimed behavior: comportamiento que se afirma
Tests already run: comandos y resultados
Known limitations: limitaciones declaradas
Audit focus: riesgos prioritarios
Required: usar Raven y emitir verdict + findings + score
```

## Regla principal

> **El Builder demuestra que funciona. El Auditor intenta demostrar que no. Raven aporta evidencia técnica.**
