import { describe, it, expect, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { WorkflowEngineService } from './workflow-engine.service.js';
import { APPROVAL_REQUEST_FLOW } from '../flows/approval-request.flow.js';
import { WorkflowInstanceSchemaEntity } from '../schemas/workflow-instance.schema.js';
import { TransitionLogSchemaEntity } from '../schemas/transition-log.schema.js';

interface StoredInstanceRecord {
  _id: string;
  definitionId: string;
  definitionVersion: number;
  currentState: string;
  context: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredLogRecord {
  _id: string;
  instanceId: string;
  fromState: string;
  toState: string;
  event: string;
  payload: Record<string, unknown>;
  timestamp: Date;
}

/**
 * Construye dobles en memoria de los modelos Mongoose para probar `WorkflowEngineService`
 * de forma aislada sin depender de una conexión real a MongoDB durante los tests unitarios.
 */
function createMongooseTestModels() {
  const instances = new Map<string, StoredInstanceRecord>();
  const logs: StoredLogRecord[] = [];

  /*
   * Envuelve un registro almacenado en `instances` para exponer métodos de documento Mongoose.
   * Al modificar propiedades y llamar `save()`, actualizamos directamente el registro en el Map
   * para que lecturas posteriores (`findById`) reflejen el nuevo estado y contexto.
   */
  const toInstanceDoc = (record: StoredInstanceRecord) => {
    const doc = {
      get _id() {
        return record._id;
      },
      set _id(val: string) {
        record._id = val;
      },
      get definitionId() {
        return record.definitionId;
      },
      set definitionId(val: string) {
        record.definitionId = val;
      },
      get definitionVersion() {
        return record.definitionVersion;
      },
      set definitionVersion(val: number) {
        record.definitionVersion = val;
      },
      get currentState() {
        return record.currentState;
      },
      set currentState(val: string) {
        record.currentState = val;
      },
      get context() {
        return record.context;
      },
      set context(val: Record<string, unknown>) {
        record.context = val;
      },
      get createdAt() {
        return record.createdAt;
      },
      set createdAt(val: Date) {
        record.createdAt = val;
      },
      get updatedAt() {
        return record.updatedAt;
      },
      set updatedAt(val: Date) {
        record.updatedAt = val;
      },
      markModified: () => undefined,
      save: async () => {
        record.updatedAt = new Date();
        instances.set(record._id, record);
        return toInstanceDoc(record);
      },
      toObject: () => ({
        ...record,
        context: { ...record.context },
      }),
    };

    return doc;
  };

  /* Envuelve un registro de log para exponer `toObject()` igual que un documento Mongoose. */
  const toLogDoc = (record: StoredLogRecord) => ({
    ...record,
    toObject: () => ({
      ...record,
      payload: { ...record.payload },
    }),
  });

  const instanceModel = {
    create: async (data: Partial<StoredInstanceRecord>) => {
      const now = new Date();
      const record: StoredInstanceRecord = {
        _id: data._id ?? 'inst-test-1',
        definitionId: data.definitionId ?? 'approval-request',
        definitionVersion: data.definitionVersion ?? 1,
        currentState: data.currentState ?? 'DRAFT',
        context: { ...(data.context ?? {}) },
        createdAt: now,
        updatedAt: now,
      };
      instances.set(record._id, record);
      return toInstanceDoc(record);
    },
    findById: (id: string) => ({
      exec: async () => {
        const found = instances.get(id);
        return found ? toInstanceDoc(found) : null;
      },
    }),
  };

  const logModel = {
    create: async (data: Partial<StoredLogRecord>) => {
      const record: StoredLogRecord = {
        _id: data._id ?? 'log-test-1',
        instanceId: data.instanceId ?? '',
        fromState: data.fromState ?? '',
        toState: data.toState ?? '',
        event: data.event ?? '',
        payload: { ...(data.payload ?? {}) },
        timestamp: new Date(),
      };
      logs.push(record);
      return toLogDoc(record);
    },
    find: (filter: { instanceId?: string }) => ({
      sort: () => ({
        exec: async () =>
          logs
            .filter((entry) =>
              filter.instanceId ? entry.instanceId === filter.instanceId : true,
            )
            .map((entry) => toLogDoc(entry)),
      }),
    }),
  };

  return { instanceModel, logModel };
}

/**
 * Suite de pruebas unitarias para verificar el comportamiento del motor de flujos
 * con los modelos Mongoose inyectados mediante `getModelToken`.
 */
describe('WorkflowEngineService', () => {
  let engine: WorkflowEngineService;

  beforeEach(async () => {
    /*
     * Armamos un módulo de prueba limpio antes de cada "it(...)" registrando
     * los tokens de ambos modelos para que NestJS resuelva las inyecciones del servicio.
     */
    const { instanceModel, logModel } = createMongooseTestModels();

    const moduleRef = await Test.createTestingModule({
      providers: [
        WorkflowEngineService,
        {
          provide: getModelToken(WorkflowInstanceSchemaEntity.name),
          useValue: instanceModel,
        },
        {
          provide: getModelToken(TransitionLogSchemaEntity.name),
          useValue: logModel,
        },
      ],
    }).compile();

    engine = moduleRef.get<WorkflowEngineService>(WorkflowEngineService);
    engine.registerDefinition(APPROVAL_REQUEST_FLOW);
  });

  it('debe crear una instancia en DRAFT y devolver el esquema de campos del paso', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    expect(instance.currentState).toBe('DRAFT');
    expect(instance.definitionId).toBe('approval-request');

    const schema = await engine.getCurrentStepSchema(instance.id);
    expect(schema.map((field) => field.name)).toEqual(['title', 'amount']);
  });

  it('debe completar el flujo DRAFT -> SUBMITTED -> APPROVED y registrar el historial', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* 1. Enviamos la solicitud con título y monto válido (> 0). */
    const afterSubmit = await engine.dispatch(instance.id, 'SUBMIT', {
      title: 'Compra de licencia',
      amount: 150,
    });
    expect(afterSubmit.instance.currentState).toBe('SUBMITTED');
    expect(afterSubmit.instance.context.title).toBe('Compra de licencia');

    /* 2. Aprobamos la solicitud indicando quién revisó. */
    const afterApprove = await engine.dispatch(instance.id, 'APPROVE', {
      reviewer: 'Ana Pérez',
    });
    expect(afterApprove.instance.currentState).toBe('APPROVED');

    /* 3. Verificamos que la bitácora guardó ambos movimientos en orden. */
    const history = await engine.getHistory(instance.id);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      fromState: 'DRAFT',
      toState: 'SUBMITTED',
      event: 'SUBMIT',
    });
    expect(history[1]).toMatchObject({
      fromState: 'SUBMITTED',
      toState: 'APPROVED',
      event: 'APPROVE',
    });
  });

  it('debe bloquear eventos adicionales cuando la instancia ya está en un estado final', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Llevamos la instancia hasta APPROVED (un estado final). */
    await engine.dispatch(instance.id, 'SUBMIT', {
      title: 'Compra de licencia',
      amount: 150,
    });
    await engine.dispatch(instance.id, 'APPROVE', {
      reviewer: 'Ana Pérez',
    });

    /* Como ya terminó el flujo, intentar despachar otro evento debe lanzar BadRequestException. */
    await expect(
      engine.dispatch(instance.id, 'REJECT', {
        reviewer: 'Carlos López',
      }),
    ).rejects.toThrow(BadRequestException);

    /* Confirmamos además que la instancia se mantuvo en APPROVED. */
    const current = await engine.getInstance(instance.id);
    expect(current.currentState).toBe('APPROVED');
  });

  it('debe bloquear SUBMIT si un campo llega con un tipo distinto al de StepFieldSchema', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Enviamos `amount` como string ("250") cuando el esquema pide `number`. */
    await expect(
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Compra de micrófono',
        amount: '250',
      }),
    ).rejects.toThrow(BadRequestException);

    /* La instancia no debe cambiar de estado si la validación falla. */
    const current = await engine.getInstance(instance.id);
    expect(current.currentState).toBe('DRAFT');
  });

  it('debe bloquear SUBMIT si faltan campos obligatorios o si el monto no es mayor que 0', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Falta "amount" -> debe lanzar BadRequestException. */
    await expect(
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Solicitud incompleta',
      }),
    ).rejects.toThrow(BadRequestException);

    /* Monto en 0 -> falla la regla "guard" -> debe lanzar BadRequestException. */
    await expect(
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Monto inválido',
        amount: 0,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe rechazar un evento no permitido en el estado actual', async () => {
    const instance = await engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Estando en DRAFT no se puede ejecutar APPROVE directamente. */
    await expect(
      engine.dispatch(instance.id, 'APPROVE', { reviewer: 'Admin' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe lanzar NotFoundException si la instancia no existe', async () => {
    await expect(engine.getInstance('id-inexistente')).rejects.toThrow(
      NotFoundException,
    );
  });
});
