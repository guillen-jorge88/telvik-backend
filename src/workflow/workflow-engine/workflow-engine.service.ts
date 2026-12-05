import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  WorkflowDefinition,
  WorkflowEventName,
  WorkflowTransitionRule,
} from '../models/workflow-definition.model.js';
import { WorkflowInstance } from '../models/workflow-instance.model.js';
import { TransitionLog } from '../models/transition-log.model.js';

// Resultado que devuelve nuestra función de evaluación antes de mover el estado.
export interface TransitionEvaluation {
  allowed: boolean; // true si puede avanzar, false si algo lo bloquea
  reason?: string; // Explicación legible del porqué se bloqueó
  rule?: WorkflowTransitionRule; // Regla encontrada si existía una transición válida
}

@Injectable()
export class WorkflowEngineService {
  // "Map" es como un diccionario rápido: guardamos definiciones por su id (ej. "approval-request")
  // e instancias por su id único.
  private readonly definitions = new Map<string, WorkflowDefinition>();
  private readonly instances = new Map<string, WorkflowInstance>();

  // Arreglo en memoria que actúa como bitácora de cada transición exitosa.
  private readonly logs: TransitionLog[] = [];

  // Registra o reemplaza una plantilla de flujo para poder crear instancias de ella.
  registerDefinition(definition: WorkflowDefinition): WorkflowDefinition {
    this.definitions.set(definition.id, definition);
    return definition;
  }

  // Busca una definición por id. Si no existe, lanza un 404 en vez de devolver undefined en silencio.
  getDefinition(definitionId: string): WorkflowDefinition {
    const def = this.definitions.get(definitionId);
    if (!def) {
      throw new NotFoundException(
        `Definición de flujo no encontrada: ${definitionId}`,
      );
    }
    return def;
  }

  // Crea una nueva ejecución (instancia) a partir de una definición registrada.
  createInstance(
    definitionId: string,
    initialContext: Record<string, unknown> = {},
  ): WorkflowInstance {
    const definition = this.getDefinition(definitionId);
    const now = new Date().toISOString();

    const instance: WorkflowInstance = {
      id: randomUUID(),
      definitionId: definition.id,
      definitionVersion: definition.version,
      currentState: definition.initialState, // Empieza siempre en el estado inicial (ej. DRAFT)
      // Copiamos initialContext con "{ ... }" para evitar modificar el objeto original por referencia.
      context: { ...initialContext },
      createdAt: now,
      updatedAt: now,
    };

    this.instances.set(instance.id, instance);
    return instance;
  }

  // Obtiene una instancia existente o lanza 404 si el id no corresponde a ninguna.
  getInstance(instanceId: string): WorkflowInstance {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new NotFoundException(
        `Instancia de flujo no encontrada: ${instanceId}`,
      );
    }
    return instance;
  }

  // Devuelve los campos del formulario que corresponden al estado actual de la instancia.
  // Si el estado no tiene campos definidos, devuelve un arreglo vacío.
  getCurrentStepSchema(instanceId: string) {
    const instance = this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);
    return definition.stepSchemas?.[instance.currentState] ?? [];
  }

  // Helper interno: determina si el estado actual ya es un estado final.
  // Es final si está listado en `definition.finalStates` o si no tiene transiciones de salida.
  private isFinalState(
    definition: WorkflowDefinition,
    stateName: string,
  ): boolean {
    const declaredFinalStates = definition.finalStates ?? [];
    if (declaredFinalStates.includes(stateName)) {
      return true;
    }

    const hasOutgoingTransitions = definition.transitions.some(
      (t) => t.from === stateName,
    );
    return !hasOutgoingTransitions;
  }

  // Verifica si un evento puede ejecutarse en la instancia sin cambiar todavía su estado.
  evaluateTransition(
    instanceId: string,
    event: WorkflowEventName,
    payload: Record<string, unknown> = {},
  ): TransitionEvaluation {
    const instance = this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);

    // 0. Si el estado actual ya es final, bloqueamos cualquier evento nuevo.
    if (this.isFinalState(definition, instance.currentState)) {
      return {
        allowed: false,
        reason: `La instancia "${instance.id}" está en el estado final "${instance.currentState}" y no acepta más eventos (como "${event}").`,
      };
    }

    // 1. Buscamos si existe una transición que parta del estado actual y responda a este evento.
    const rule = definition.transitions.find(
      (t) => t.from === instance.currentState && t.event === event,
    );

    if (!rule) {
      return {
        allowed: false,
        reason: `El evento "${event}" no es válido desde el estado "${instance.currentState}".`,
      };
    }

    // 2. Combinamos los datos ya guardados en la instancia con los datos nuevos del payload.
    const mergedData = { ...instance.context, ...payload };

    // 3. Validamos que todos los campos obligatorios de la regla tengan algún valor útil.
    if (rule.requiredFields?.length) {
      const missingFields = rule.requiredFields.filter((field) => {
        const value = mergedData[field];
        return value === undefined || value === null || value === '';
      });

      if (missingFields.length > 0) {
        return {
          allowed: false,
          reason: `Faltan campos requeridos para la transición: ${missingFields.join(', ')}.`,
          rule,
        };
      }
    }

    // 4. Si la regla tiene una función "guard", la ejecutamos para validar condiciones extra.
    if (rule.guard && !rule.guard(instance.context, payload)) {
      return {
        allowed: false,
        reason: `La regla de guarda rechazó la transición "${event}" desde "${instance.currentState}".`,
        rule,
      };
    }

    // Si pasó todas las revisiones, la transición es válida.
    return { allowed: true, rule };
  }

  // Ejecuta el cambio de estado si la transición es válida; si no, lanza error 400.
  dispatch(
    instanceId: string,
    event: WorkflowEventName,
    payload: Record<string, unknown> = {},
  ): { instance: WorkflowInstance; log: TransitionLog } {
    const evaluation = this.evaluateTransition(instanceId, event, payload);

    if (!evaluation.allowed || !evaluation.rule) {
      throw new BadRequestException(
        evaluation.reason ?? 'Transición no permitida.',
      );
    }

    const instance = this.getInstance(instanceId);
    const fromState = instance.currentState;
    const toState = evaluation.rule.to;
    const timestamp = new Date().toISOString();

    // Actualizamos estado, acumulamos datos en el contexto y refrescamos la fecha de cambio.
    instance.currentState = toState;
    instance.context = { ...instance.context, ...payload };
    instance.updatedAt = timestamp;

    // Creamos el registro de auditoría de este movimiento.
    const log: TransitionLog = {
      id: randomUUID(),
      instanceId: instance.id,
      fromState,
      toState,
      event,
      payload,
      timestamp,
    };

    this.logs.push(log);

    return { instance, log };
  }

  // Devuelve todo el historial de transiciones de una instancia específica.
  getHistory(instanceId: string): TransitionLog[] {
    this.getInstance(instanceId);
    return this.logs.filter((log) => log.instanceId === instanceId);
  }
}
