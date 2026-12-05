import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  StepFieldSchema,
  WorkflowDefinition,
  WorkflowEventName,
  WorkflowTransitionRule,
} from '../models/workflow-definition.model.js';
import { WorkflowInstance } from '../models/workflow-instance.model.js';
import { TransitionLog } from '../models/transition-log.model.js';
import {
  WorkflowInstanceDocument,
  WorkflowInstanceSchemaEntity,
} from '../schemas/workflow-instance.schema.js';
import {
  TransitionLogDocument,
  TransitionLogSchemaEntity,
} from '../schemas/transition-log.schema.js';

export interface TransitionEvaluation {
  allowed: boolean; // Indica si la transición cumple todas las validaciones
  reason?: string; // Detalle del motivo si `allowed` es `false`
  rule?: WorkflowTransitionRule; // Regla coincidente encontrada en la definición
}

/**
 * Motor de flujos respaldado por MongoDB mediante Mongoose:
 * mantiene definiciones de flujo en memoria, persiste instancias en `workflow_instances`,
 * valida esquemas/reglas/guardas y registra la bitácora en `transition_logs`.
 */
@Injectable()
export class WorkflowEngineService {
  /* Diccionario en memoria con las definiciones registradas (ej. "approval-request"). */
  private readonly definitions = new Map<string, WorkflowDefinition>();

  constructor(
    @InjectModel(WorkflowInstanceSchemaEntity.name)
    private readonly instanceModel: Model<WorkflowInstanceDocument>,
    @InjectModel(TransitionLogSchemaEntity.name)
    private readonly logModel: Model<TransitionLogDocument>,
  ) {}

  /**
   * Normaliza un documento de `workflow_instances` al contrato `WorkflowInstance`.
   * @param doc Documento recuperado o guardado por Mongoose.
   * @returns Objeto `WorkflowInstance` con fechas serializadas en ISO 8601.
   */
  private toWorkflowInstance(doc: WorkflowInstanceDocument): WorkflowInstance {
    const raw = doc.toObject() as {
      _id: string;
      definitionId: string;
      definitionVersion: number;
      currentState: string;
      context?: Record<string, unknown>;
      createdAt?: Date | string;
      updatedAt?: Date | string;
    };

    const createdAtIso =
      raw.createdAt instanceof Date
        ? raw.createdAt.toISOString()
        : (raw.createdAt ?? new Date().toISOString());
    const updatedAtIso =
      raw.updatedAt instanceof Date
        ? raw.updatedAt.toISOString()
        : (raw.updatedAt ?? createdAtIso);

    return {
      id: String(raw._id),
      definitionId: raw.definitionId,
      definitionVersion: raw.definitionVersion,
      currentState: raw.currentState,
      context: raw.context ?? {},
      createdAt: createdAtIso,
      updatedAt: updatedAtIso,
    };
  }

  /**
   * Normaliza un documento de `transition_logs` al contrato `TransitionLog`.
   * @param doc Documento de auditoría recuperado o creado por Mongoose.
   * @returns Objeto `TransitionLog` con `timestamp` en formato ISO 8601.
   */
  private toTransitionLog(doc: TransitionLogDocument): TransitionLog {
    const raw = doc.toObject() as {
      _id?: string;
      id?: string;
      instanceId: string;
      fromState: string;
      toState: string;
      event: string;
      payload?: Record<string, unknown>;
      timestamp?: Date | string;
    };

    const timestampIso =
      raw.timestamp instanceof Date
        ? raw.timestamp.toISOString()
        : (raw.timestamp ?? new Date().toISOString());

    return {
      id: String(raw.id ?? raw._id ?? randomUUID()),
      instanceId: raw.instanceId,
      fromState: raw.fromState,
      toState: raw.toState,
      event: raw.event,
      payload: raw.payload ?? {},
      timestamp: timestampIso,
    };
  }

  /**
   * Registra o reemplaza una definición de flujo en el motor.
   * @param definition Plantilla completa del flujo.
   * @returns La definición registrada.
   */
  registerDefinition(definition: WorkflowDefinition): WorkflowDefinition {
    this.definitions.set(definition.id, definition);
    return definition;
  }

  /**
   * Busca una definición por su identificador y lanza 404 si no existe.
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
   * Crea una nueva instancia en su estado inicial y la guarda en MongoDB.
   * @param definitionId Identificador de la definición de flujo.
   * @param initialContext Datos iniciales opcionales para el contexto.
   * @returns La instancia creada y persistida.
   */
  async createInstance(
    definitionId: string,
    initialContext: Record<string, unknown> = {},
  ): Promise<WorkflowInstance> {
    const definition = this.getDefinition(definitionId);

    /* Clonamos `initialContext` para evitar mutar el objeto de entrada. */
    const createdDoc = await this.instanceModel.create({
      _id: randomUUID(),
      definitionId: definition.id,
      definitionVersion: definition.version,
      currentState: definition.initialState,
      context: { ...initialContext },
    });

    return this.toWorkflowInstance(createdDoc);
  }

  /**
   * Busca el documento de instancia en MongoDB o lanza 404 si no existe.
   * @param instanceId Identificador único de la instancia.
   * @returns Documento hidratado de `WorkflowInstanceSchemaEntity`.
   */
  private async findInstanceDocOrThrow(
    instanceId: string,
  ): Promise<WorkflowInstanceDocument> {
    const doc = await this.instanceModel.findById(instanceId).exec();
    if (!doc) {
      throw new NotFoundException(
        `Instancia de flujo no encontrada: ${instanceId}`,
      );
    }
    return doc;
  }

  /**
   * Consulta una instancia por ID desde MongoDB.
   * @param instanceId Identificador único de la instancia.
   * @returns La instancia encontrada.
   */
  async getInstance(instanceId: string): Promise<WorkflowInstance> {
    const doc = await this.findInstanceDocOrThrow(instanceId);
    return this.toWorkflowInstance(doc);
  }

  /**
   * Obtiene el esquema de campos del formulario correspondiente al estado actual.
   * @param instanceId Identificador único de la instancia.
   * @returns Lista de campos `StepFieldSchema` para el paso actual.
   */
  async getCurrentStepSchema(instanceId: string): Promise<StepFieldSchema[]> {
    const instance = await this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);
    return definition.stepSchemas?.[instance.currentState] ?? [];
  }

  /**
   * Verifica si un estado es terminal (por `finalStates` o por no tener transiciones de salida).
   * @param definition Definición del flujo.
   * @param stateName Nombre del estado a evaluar.
   * @returns `true` si es estado final, `false` en caso contrario.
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
   * Valida que un valor coincida con el tipo declarado en `StepFieldSchema`.
   * @param field Esquema del campo.
   * @param value Valor recibido en `payload`.
   * @returns `true` si el tipo es válido, `false` si no coincide.
   */
  private isValidFieldType(field: StepFieldSchema, value: unknown): boolean {
    switch (field.type) {
      case 'text':
        return typeof value === 'string';
      case 'number':
        /* Evitamos `NaN`, ya que en JavaScript `typeof NaN === 'number'`. */
        return typeof value === 'number' && !Number.isNaN(value);
      case 'boolean':
        return typeof value === 'boolean';
      case 'select':
        if (field.options?.length) {
          return field.options.includes(String(value));
        }
        return typeof value === 'string' || typeof value === 'number';
      default:
        return true;
    }
  }

  /**
   * Revisa los tipos de los campos enviados en `payload` según el esquema del paso actual.
   * @param schema Campos configurados para el estado actual.
   * @param payload Datos recibidos en el evento.
   * @returns Arreglo de errores de tipo encontrados.
   */
  private validatePayloadTypes(
    schema: StepFieldSchema[],
    payload: Record<string, unknown>,
  ): string[] {
    const errors: string[] = [];

    for (const field of schema) {
      if (
        Object.prototype.hasOwnProperty.call(payload, field.name) &&
        payload[field.name] !== undefined &&
        payload[field.name] !== null
      ) {
        const value = payload[field.name];
        if (!this.isValidFieldType(field, value)) {
          errors.push(
            `El campo "${field.name}" debe ser de tipo "${field.type}".`,
          );
        }
      }
    }

    return errors;
  }

  /**
   * Evalúa si una transición es válida en la instancia sin mutar su estado.
   * @param instanceId Identificador único de la instancia.
   * @param event Nombre del evento a evaluar.
   * @param payload Datos enviados en el evento.
   * @returns Resultado de la evaluación (`allowed`, `reason` y `rule`).
   */
  async evaluateTransition(
    instanceId: string,
    event: WorkflowEventName,
    payload: Record<string, unknown> = {},
  ): Promise<TransitionEvaluation> {
    const instance = await this.getInstance(instanceId);
    const definition = this.getDefinition(instance.definitionId);

    /* Bloqueamos cualquier evento si la instancia ya está en un estado final. */
    if (this.isFinalState(definition, instance.currentState)) {
      return {
        allowed: false,
        reason: `La instancia "${instance.id}" está en el estado final "${instance.currentState}" y no acepta más eventos (como "${event}").`,
      };
    }

    /* Buscamos la regla que aplique para el estado actual y el evento solicitado. */
    const rule = definition.transitions.find(
      (t) => t.from === instance.currentState && t.event === event,
    );

    if (!rule) {
      return {
        allowed: false,
        reason: `El evento "${event}" no es válido desde el estado "${instance.currentState}".`,
      };
    }

    /* Validamos tipos de datos de los campos definidos en el esquema del paso. */
    const stepSchema = definition.stepSchemas?.[instance.currentState] ?? [];
    const typeErrors = this.validatePayloadTypes(stepSchema, payload);
    if (typeErrors.length > 0) {
      return {
        allowed: false,
        reason: typeErrors.join(' '),
        rule,
      };
    }

    /* Unimos el contexto ya persistido con el payload entrante para comprobar requeridos. */
    const mergedData = { ...instance.context, ...payload };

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

    /* Ejecutamos la guarda de negocio si la regla define una. */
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
   * Valida y ejecuta una transición en MongoDB, guardando el nuevo estado/contexto
   * y creando el registro de auditoría en `transition_logs`.
   * @param instanceId Identificador único de la instancia.
   * @param event Nombre del evento a despachar.
   * @param payload Datos enviados en este paso.
   * @returns Instancia actualizada y log de transición persistido.
   */
  async dispatch(
    instanceId: string,
    event: WorkflowEventName,
    payload: Record<string, unknown> = {},
  ): Promise<{ instance: WorkflowInstance; log: TransitionLog }> {
    const evaluation = await this.evaluateTransition(
      instanceId,
      event,
      payload,
    );

    if (!evaluation.allowed || !evaluation.rule) {
      throw new BadRequestException(
        evaluation.reason ?? 'Transición no permitida.',
      );
    }

    const doc = await this.findInstanceDocOrThrow(instanceId);
    const fromState = doc.currentState;
    const toState = evaluation.rule.to;

    /* Actualizamos estado y fusionamos el contexto en el documento de la instancia. */
    doc.currentState = toState;
    doc.context = { ...(doc.context ?? {}), ...payload };
    doc.markModified('context'); // Necesario para campos Mixed en Mongoose
    const savedDoc = await doc.save();

    /* Persistimos la entrada de auditoría en `transition_logs`. */
    const createdLogDoc = await this.logModel.create({
      _id: randomUUID(),
      instanceId: String(savedDoc._id),
      fromState,
      toState,
      event,
      payload: { ...payload },
    });

    return {
      instance: this.toWorkflowInstance(savedDoc),
      log: this.toTransitionLog(createdLogDoc),
    };
  }

  /**
   * Recupera el historial de transiciones de una instancia ordenado cronológicamente.
   * @param instanceId Identificador único de la instancia.
   * @returns Lista de registros `TransitionLog` de la instancia.
   */
  async getHistory(instanceId: string): Promise<TransitionLog[]> {
    await this.findInstanceDocOrThrow(instanceId);
    const logDocs = await this.logModel
      .find({ instanceId })
      .sort({ timestamp: 1 })
      .exec();
    return logDocs.map((d) => this.toTransitionLog(d));
  }
}
