import { describe, it, expect, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

/*
 * Importamos el controlador y el servicio que necesita para funcionar.
 * Recuerda ".js" al final porque el proyecto usa ESM.
 */
import { WorkflowController } from './workflow.controller.js';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';
import { APPROVAL_REQUEST_FLOW } from './flows/approval-request.flow.js';
import { WorkflowInstanceSchemaEntity } from './schemas/workflow-instance.schema.js';
import { TransitionLogSchemaEntity } from './schemas/transition-log.schema.js';

/**
 * Suite de pruebas unitarias para verificar la delegación de rutas en `WorkflowController`.
 */
describe('WorkflowController', () => {
  let controller: WorkflowController;
  let engine: WorkflowEngineService;

  beforeEach(async () => {
    /*
     * Creamos un módulo de prueba que incluya el controlador, el servicio y los
     * modelos simulados de Mongoose que `WorkflowEngineService` requiere.
     */
    const instances = new Map<string, Record<string, unknown>>();
    const logs: Record<string, unknown>[] = [];

    /*
     * Mantiene getters/setters ligados al objeto `state` del mapa para que los cambios
     * hechos en `doc` (`currentState`, `context`) persistan al llamar `save()` o `findById()`.
     */
    const buildDoc = (state: Record<string, unknown>) => ({
      get _id() {
        return state._id;
      },
      set _id(val: unknown) {
        state._id = val;
      },
      get definitionId() {
        return state.definitionId;
      },
      set definitionId(val: unknown) {
        state.definitionId = val;
      },
      get definitionVersion() {
        return state.definitionVersion;
      },
      set definitionVersion(val: unknown) {
        state.definitionVersion = val;
      },
      get currentState() {
        return state.currentState;
      },
      set currentState(val: unknown) {
        state.currentState = val;
      },
      get context() {
        return state.context;
      },
      set context(val: unknown) {
        state.context = val;
      },
      get createdAt() {
        return state.createdAt;
      },
      set createdAt(val: unknown) {
        state.createdAt = val;
      },
      get updatedAt() {
        return state.updatedAt;
      },
      set updatedAt(val: unknown) {
        state.updatedAt = val;
      },
      markModified: () => undefined,
      save: async () => {
        state.updatedAt = new Date();
        instances.set(String(state._id), state);
        return buildDoc(state);
      },
      toObject: () => ({
        ...state,
        context:
          state.context && typeof state.context === 'object'
            ? { ...(state.context as Record<string, unknown>) }
            : {},
      }),
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [WorkflowController],
      providers: [
        WorkflowEngineService,
        {
          provide: getModelToken(WorkflowInstanceSchemaEntity.name),
          useValue: {
            create: async (data: Record<string, unknown>) => {
              const now = new Date();
              const state: Record<string, unknown> = {
                ...data,
                context:
                  data.context && typeof data.context === 'object'
                    ? { ...(data.context as Record<string, unknown>) }
                    : {},
                createdAt: now,
                updatedAt: now,
              };
              instances.set(String(data._id), state);
              return buildDoc(state);
            },
            findById: (id: string) => ({
              exec: async () => {
                const found = instances.get(id);
                return found ? buildDoc(found) : null;
              },
            }),
          },
        },
        {
          provide: getModelToken(TransitionLogSchemaEntity.name),
          useValue: {
            create: async (data: Record<string, unknown>) => {
              const logState: Record<string, unknown> = {
                ...data,
                payload:
                  data.payload && typeof data.payload === 'object'
                    ? { ...(data.payload as Record<string, unknown>) }
                    : {},
                timestamp: new Date(),
              };
              logs.push(logState);
              return {
                ...logState,
                toObject: () => ({
                  ...logState,
                  payload:
                    logState.payload && typeof logState.payload === 'object'
                      ? { ...(logState.payload as Record<string, unknown>) }
                      : {},
                }),
              };
            },
            find: () => ({
              sort: () => ({
                exec: async () =>
                  logs.map((entry) => ({
                    ...entry,
                    toObject: () => ({
                      ...entry,
                      payload:
                        entry.payload && typeof entry.payload === 'object'
                          ? { ...(entry.payload as Record<string, unknown>) }
                          : {},
                    }),
                  })),
              }),
            }),
          },
        },
      ],
    }).compile();

    controller = moduleRef.get<WorkflowController>(WorkflowController);
    engine = moduleRef.get<WorkflowEngineService>(WorkflowEngineService);

    /* Registramos el flujo para poder probar endpoints de instancias y eventos. */
    engine.registerDefinition(APPROVAL_REQUEST_FLOW);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  it('debe crear una instancia en DRAFT y permitir despachar SUBMIT', async () => {
    /* Simulamos una petición POST /workflow/instances. */
    const created = await controller.createInstance({
      definitionId: APPROVAL_REQUEST_FLOW.id,
    });
    expect(created.currentState).toBe('DRAFT');

    /* Simulamos una petición POST /workflow/instances/:id/events con el evento SUBMIT. */
    const result = await controller.dispatchEvent(created.id, {
      event: 'SUBMIT',
      payload: {
        title: 'Compra de micrófono',
        amount: 250,
      },
    });

    expect(result.instance.currentState).toBe('SUBMITTED');
  });
});
