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

export interface TransitionEvaluation {
  allowed: boolean; // true si puede avanzar, false si algo lo bloquea
  reason?: string; // Explicación legible del porqué se bloqueó
  rule?: WorkflowTransitionRule; // Regla encontrada si existía una transición válida
}

/**
 * Servicio central del motor de flujos en memoria que gestiona definiciones,
 * instancias, esquemas por paso, evaluación de transiciones y bitácora de historial.
 */
@Injectable()
export class WorkflowEngineService {
  /*
   * "Map" es como un diccionario rápido: guardamos definiciones por su id (ej. "approval-request")
   * e instancias por su id único.
   */
  private readonly definitions = new Map<string, WorkflowDefinition>();
  private readonly instances = new Map<string, WorkflowInstance>();

  /* Arreglo en memoria que actúa como bitácora de cada transición exitosa. */
  private readonly logs: TransitionLog[] = [];

  /**
   * Registra o reemplaza una plantilla de flujo para poder crear instancias de ella.
   * @param definition Plantilla completa de flujo a registrar.
   * @returns La definición registrada.
   */
  registerDefinition(definition: WorkflowDefinition): WorkflowDefinition {
    this.definitions.set(definition.id, definition);
    return definition;
  }

  /**
   * Busca una definición por id y lanza 404 si no existe.
   * @param definitionId Identificador único de la definición.
   * @returns La definición encontrada.
   */
  getDefinition(definitionId: string): WorkflowDefinition {
    const def = this.definitions.get(definitionId);
    if (!def) {
      throw new NotFoundException(
        `Definición de flujo no encontrada: ${definitionId}`,
      );
    }
    return def;
  }

  /**
   * Crea una nueva ejecución (instancia) a partir de una definición registrada.
   * @param definitionId Identificador de la definición de flujo.
   * @param initialContext Datos iniciales opcionales para la instancia.
   * @returns La instancia recién creada en su estado inicial.
   */
  createInstance(
    definitionId: string,
    initialContext: Record<string, unknown> = {},
  ): WorkflowInstance {
    const definition = this.getDefinition(definitionId);
    const now = new Date().toISOString();

    /* Copiamos initialContext con "{ ... }" para evitar modificar el objeto original por referencia. */
    const instance: WorkflowInstance = {
      id: randomUUID(),
      definitionId: definition.id,
      definitionVersion: definition.version,
      currentState: definition.initialState,
      context: { ...initialContext },
      createdAt: now,
      updatedAt: now,
    };

    this.instances.set(instance.id, instance);
    return instance;
  }

  /**
   * Obtiene una instancia existente o lanza 404 si el id no corresponde a ninguna.
   * @param instanceId Identificador único de la instancia.
   * @returns La instancia encontrada.
   */
  getInstance(instanceId: string): WorkflowInstance {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new NotFoundException(
        `Instancia de flujo no encontrada: ${instanceId}`,
      );
    }
    return instance;
  }

  /**
   * Devuelve los campos del formulario que corresponden al estado actual de la instancia.
   * @param instanceId Identificador único de la instancia.
   * @returns Arreglo de campos del paso actual o arreglo vacío si no hay esquema definido.
   */
  getCurrentStepSchema(instanceId: string) {
    const instance = this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);
    return definition.stepSchemas?.[instance.currentState] ?? [];
  }

  /**
   * Determina si un estado ya es un estado final según `finalStates` o ausencia de salidas.
   * @param definition Definición del flujo asociada a la instancia.
   * @param stateName Nombre del estado a evaluar.
   * @returns `true` si el estado es final, `false` en caso contrario.
   */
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

  /**
   * Verifica si un evento puede ejecutarse en la instancia sin cambiar todavía su estado.
   * @param instanceId Identificador único de la instancia.
   * @param event Nombre del evento a evaluar.
   * @param payload Datos enviados junto con el evento.
   * @returns Resultado de la evaluación con `allowed`, `reason` opcional y `rule` si aplica.
   */
  evaluateTransition(
    instanceId: string,
    event: WorkflowEventName,
    payload: Record<string, unknown> = {},
  ): TransitionEvaluation {
    const instance = this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);

    /* Si el estado actual ya es final, bloqueamos cualquier evento nuevo. */
    if (this.isFinalState(definition, instance.currentState)) {
      return {
        allowed: false,
        reason: `La instancia "${instance.id}" está en el estado final "${instance.currentState}" y no acepta más eventos (como "${event}").`,
      };
    }

    /* Buscamos si existe una transición que parta del estado actual y responda a este evento. */
    const rule = definition.transitions.find(
      (t) => t.from === instance.currentState && t.event === event,
    );

    if (!rule) {
      return {
        allowed: false,
        reason: `El evento "${event}" no es válido desde el estado "${instance.currentState}".`,
      };
    }

    /* Combinamos los datos ya guardados en la instancia con los datos nuevos del payload. */
    const mergedData = { ...instance.context, ...payload };

    /* Validamos que todos los campos obligatorios de la regla tengan algún valor útil. */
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

    /* Si la regla tiene una función "guard", la ejecutamos para validar condiciones extra. */
    if (rule.guard && !rule.guard(instance.context, payload)) {
      return {
        allowed: false,
        reason: `La regla de guarda rechazó la transición "${event}" desde "${instance.currentState}".`,
        rule,
      };
    }

    return { allowed: true, rule };
  }

  /**
   * Ejecuta el cambio de estado si la transición es válida; si no, lanza error 400.
   * @param instanceId Identificador único de la instancia.
   * @param event Nombre del evento a despachar.
   * @param payload Datos enviados en el paso para fusionar en el contexto.
   * @returns Objeto con la `instance` actualizada y el `log` de auditoría generado.
   */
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

    /* Actualizamos estado, acumulamos datos en el contexto y refrescamos la fecha de cambio. */
    instance.currentState = toState;
    instance.context = { ...instance.context, ...payload };
    instance.updatedAt = timestamp;

    /* Creamos el registro de auditoría de este movimiento. */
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

  /**
   * Devuelve todo el historial de transiciones de una instancia específica.
   * @param instanceId Identificador único de la instancia.
   * @returns Lista de registros de transición de esa instancia.
   */
  getHistory(instanceId: string): TransitionLog[] {
    this.getInstance(instanceId);
    return this.logs.filter((log) => log.instanceId === instanceId);
  }
}
